import type { ModelProfile } from "./capabilities.ts";
import { coolingDown, FREE_ROW, learnedQuality, PAID_ROW, PROVIDER_ROW, reliability, sampleReliability, statsKey, type ModelStats } from "./health.ts";
import type { AliasProfile, RoutingMode } from "./policy.ts";
import type { ModelPrice } from "./pricing.ts";

/**
 * Orders the models one step may try (ADR 0066). Pure: candidates, learned stats and the role's needs in, an order out,
 * with a reason for every model left out. The router executes the order; this file only decides it.
 *
 * Automatic modes score each candidate m with
 *
 *     score(m) = p(m) · u(m) / (1 + λ · t(m))
 *
 * - p: probability of a good answer, drawn from the Beta posterior of its record (Thompson sampling) or its mean;
 * - u = w_q · Q + w_s · S + w_c · C, the role's weights over quality, speed and cost, each in [0, 1]; Q is the estimate
 *   from the name, moved by the QA's verdicts on the model's work (a Beta posterior, health.ts);
 *   below the role's quality floor u is halved, so weak models only fill in at the end;
 * - t: expected time of one attempt in units of ten seconds, λ the role's weight on speed.
 *
 * Trying in order of p · u / cost is the classic rule for searching alternatives in sequence (minimise the expected
 * cost until the first success: sort by cost / probability); the value term keeps a fast but weak model from winning.
 */
export type CandidateSource = "pinned" | "preferred" | "default" | "chain" | "catalog";

export interface Candidate {
  provider: string;
  model: string;
  free: boolean;
  price: ModelPrice;
  profile: ModelProfile;
  trainsOnData: boolean;
  source: CandidateSource;
}

export interface RouteNeed {
  profile: AliasProfile;
  withTools: boolean;
  promptTokens: number;
  privateContent: boolean;
  /**
   * A step of work with tools (a workflow step, a ticket): a model below the role's quality floor is left out instead of
   * filling in at the end. A weak model there does not answer worse, it loops (24 identical calls of Llama 3.3 in the
   * design step, UGR-11, 05.12.2026) and the run is lost. A conversation keeps the fill-in: someone waits for an answer.
   */
  floor?: boolean;
}

export const BELOW_FLOOR = "unter der Mindestqualität der Rolle";

/**
 * Proven work first (Planungs-Pipeline PL1). A model is proven when the QA accepted at least this much of its work
 * (decayed verdicts, health.ts). In a step of work, proven models go before unproven ones; an unproven model goes
 * first only on probation, in one of PROBATION steps (drawn, when exploring). And the floor cannot be higher than the
 * best proven model minus FLOOR_MARGIN: the floor is an estimate, the proven model a fact (07.12.2026: DeepSeek V4 Pro,
 * the only model with accepted work, stood at 0.37 and fell under the developer's floor of 0.72, while free models
 * that never delivered anything stayed above it on the estimate from their name).
 */
export const PROVEN_GOOD = 1;
export const PROBATION = 0.2;
export const FLOOR_MARGIN = 0.05;

const proven = (record: ModelStats | undefined) => (record?.good ?? 0) >= PROVEN_GOOD;

/** The floor a step of work holds: the role's, lowered to just below the best proven model when that one is under it. */
export function workFloor(candidates: readonly Candidate[], stats: ReadonlyMap<string, ModelStats>, need: RouteNeed): number {
  let best: number | null = null;
  for (const candidate of candidates) {
    if (need.privateContent && candidate.trainsOnData) continue;
    const record = stats.get(statsKey(candidate.provider, candidate.model));
    if (!proven(record)) continue;
    const quality = learnedQuality(record, candidate.profile.quality);
    best = best === null ? quality : Math.max(best, quality);
  }
  return best === null ? need.profile.minQuality : Math.min(need.profile.minQuality, best - FLOOR_MARGIN);
}

export interface PlannedTarget extends Candidate {
  /** Null in manual order. */
  score: number | null;
  /** Why it stands where it stands, for the portal: "gewählt", "kostenlos", "abkühlen bis …". */
  note: string;
}

export interface RoutePlan {
  targets: PlannedTarget[];
  skipped: { provider: string; model: string; reason: string }[];
}

export interface PlanInput {
  mode: RoutingMode;
  /** Explicit choices first (pinned, preferred), then the role default and the chain, then the catalog. */
  candidates: Candidate[];
  stats: Map<string, ModelStats>;
  need: RouteNeed;
  paidFallback: boolean;
  explore: boolean;
  now: number;
  random: () => number;
  /** In the first pass at most this many models per provider, so one exhausted account does not use up every attempt. */
  perProvider?: number;
}

export const PRIVATE_REASON = "gesperrt (strenge Datenrichtlinie, Anbieter wertet Daten aus)";
/** Typical step of an agent: what a call is expected to cost, for the cost score. */
const TYPICAL_INPUT = 8_000;
const TYPICAL_OUTPUT = 1_000;
/** A call at this price scores 0.5 on cost. */
const COST_SCALE_USD = 0.01;

const explicit = (candidate: Candidate) => candidate.source === "pinned" || candidate.source === "preferred";

export function planRoute(input: PlanInput): RoutePlan {
  const { need, stats, now } = input;
  const skipped: RoutePlan["skipped"] = [];
  const seen = new Set<string>();
  const unique = input.candidates.filter((candidate) => {
    const key = statsKey(candidate.provider, candidate.model);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const main: PlannedTarget[] = [];
  const paid: PlannedTarget[] = [];
  const later: (PlannedTarget & { until: number })[] = [];
  const work = Boolean(need.floor && need.withTools);
  const floor = work ? workFloor(unique, stats, need) : need.profile.minQuality;
  // Unproven models go first in about one of five steps of work, so new ones still get a chance (PROBATION).
  const probation = input.explore && input.random() < PROBATION;

  for (const candidate of unique) {
    if (need.privateContent && candidate.trainsOnData) {
      skipped.push({ provider: candidate.provider, model: candidate.model, reason: PRIVATE_REASON });
      continue;
    }
    const record = stats.get(statsKey(candidate.provider, candidate.model));
    const providerRecord = stats.get(statsKey(candidate.provider, PROVIDER_ROW));
    // A spent daily quota of free requests (OpenRouter's "free-models-per-day") holds back all free models of the provider.
    // An account without credit holds back its paid models; the free ones of the same provider still answer.
    const freeRecord = stats.get(statsKey(candidate.provider, candidate.free ? FREE_ROW : PAID_ROW));
    const window = Math.min(record?.contextLimit ?? Number.POSITIVE_INFINITY, candidate.profile.context ?? Number.POSITIVE_INFINITY);
    if (need.promptTokens >= window && !(candidate.source === "pinned")) {
      skipped.push({ provider: candidate.provider, model: candidate.model, reason: `Kontext zu klein (${Math.round(window / 1000)} Tsd. Tokens)` });
      continue;
    }
    if (need.floor && need.withTools && !explicit(candidate)) {
      const quality = learnedQuality(record, candidate.profile.quality);
      if (quality < floor) {
        skipped.push({ provider: candidate.provider, model: candidate.model, reason: `${BELOW_FLOOR} (${quality.toFixed(2)} < ${floor.toFixed(2)})` });
        continue;
      }
    }
    const auto = input.mode !== "manual";
    if (input.mode === "free" && !candidate.free && candidate.source !== "pinned") {
      if (!input.paidFallback) {
        skipped.push({ provider: candidate.provider, model: candidate.model, reason: "kostenpflichtig (Free-Modus)" });
        continue;
      }
    }
    const score = auto ? scoreOf(candidate, record, need, input.explore ? input.random : null) : null;
    const target: PlannedTarget = { ...candidate, score, note: noteOf(candidate) };

    // Waiting out a rate limit, an outage or a refused key: tried only after everything else.
    const cooling = [record, providerRecord, freeRecord].filter((entry) => coolingDown(entry, now)).map((entry) => entry!.cooldownUntil!);
    const toolless = need.withTools && (record?.noTools === true || !candidate.profile.tools);
    if (!(candidate.source === "pinned") && (cooling.length || toolless)) {
      const until = cooling.length ? Math.max(...cooling) : now;
      later.push({ ...target, until, note: cooling.length ? `wartet bis ${new Date(until).toISOString().slice(11, 16)} UTC` : "ohne Werkzeuge" });
      continue;
    }
    if (input.mode === "free" && !candidate.free && candidate.source !== "pinned") paid.push({ ...target, note: "kostenpflichtig, nur als letzte Rettung" });
    else main.push(target);
  }

  const ordered = (targets: PlannedTarget[]) => {
    if (input.mode === "manual") return targets;
    const first = targets.filter(explicit);
    const rest = targets.filter((target) => !explicit(target)).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    if (!work || probation) return [...first, ...spread(rest, input.perProvider ?? 2)];
    const known = (target: PlannedTarget) => proven(stats.get(statsKey(target.provider, target.model)));
    return [...first, ...spread(rest.filter(known), input.perProvider ?? 2), ...spread(rest.filter((target) => !known(target)), input.perProvider ?? 2)];
  };
  later.sort((a, b) => a.until - b.until);
  return { targets: [...ordered(main), ...ordered(paid), ...later.map(({ until: _until, ...target }) => target)], skipped };
}

/** p · u / (1 + λ t), see the comment at the top. */
export function scoreOf(candidate: Candidate, record: ModelStats | undefined, need: RouteNeed, random: (() => number) | null): number {
  const { profile } = candidate;
  const weights = need.profile;
  const p = random ? sampleReliability(record, random) : reliability(record);
  const observed = (record?.ok ?? 0) + (record?.failed ?? 0);
  const badRate = observed ? (record?.badOutput ?? 0) / (observed + 1) : 0;
  // The estimate from the name, moved by the QA's verdicts on the model's work (health.ts, learnedQuality).
  let quality = learnedQuality(record, profile.quality) * (1 - 0.5 * badRate);
  if (weights.coding && profile.coding) quality += 0.04;
  if (weights.effort === "high" && profile.reasoning) quality += 0.03;
  quality = Math.min(1, quality);

  // Speed: the prior until a few answers were timed, then more and more the measured latency (10 s scores 0.5).
  const measured = record?.latencyMs ?? null;
  const trust = measured === null ? 0 : Math.min(1, (record?.ok ?? 0) / 5);
  const speed = trust * (measured === null ? 0 : 1 / (1 + measured / 10_000)) + (1 - trust) * profile.speed;

  const callUsd = candidate.free ? 0 : (TYPICAL_INPUT * candidate.price.inputUsdPerM + TYPICAL_OUTPUT * candidate.price.outputUsdPerM) / 1_000_000;
  const cost = 1 / (1 + callUsd / COST_SCALE_USD);

  let value = weights.quality * quality + weights.speed * speed + weights.cost * cost;
  if (quality < weights.minQuality) value *= 0.5;
  const seconds = measured === null ? 3 + 27 * (1 - profile.speed) : measured / 1000;
  return (p * value) / (1 + weights.speed * (seconds / 10));
}

/** Round-robin over providers for the first `per` models of each, the rest after in score order. */
function spread(targets: PlannedTarget[], per: number): PlannedTarget[] {
  const taken = new Map<string, number>();
  const first: PlannedTarget[] = [];
  const rest: PlannedTarget[] = [];
  for (const target of targets) {
    const count = taken.get(target.provider) ?? 0;
    if (count < per) {
      first.push(target);
      taken.set(target.provider, count + 1);
    } else rest.push(target);
  }
  return [...first, ...rest];
}

function noteOf(candidate: Candidate): string {
  if (candidate.source === "pinned") return "im Gespräch gewählt";
  if (candidate.source === "preferred") return "für den Mitarbeiter gewählt";
  if (candidate.source === "default") return "Standard der Rolle";
  return candidate.free ? "kostenlos" : "";
}
