import type { Env } from "../env.ts";
import { EmptyResponseError, ModelError } from "./port.ts";

/**
 * What the platform has learned about each model of a tenant: how often it answers, how fast, when it may be asked
 * again after a rate limit, and what it refused. The router reads it before a call and writes what it saw after,
 * so routing improves with every call without anyone tuning it.
 *
 * The math, kept small enough to check by hand:
 * - Reliability is a Beta posterior: α = 2 + good answers, β = 1 + failures. The prior is optimistic on purpose,
 *   so a model nobody tried yet gets tried (exploration); its mean is α / (α + β).
 * - Counts decay with a half-life of three days, so the posterior follows a provider that got better or worse.
 * - Latency is an exponentially weighted mean (weight 0.3 for the newest answer).
 * - A failure that will heal on its own (rate limit, outage, timeout) opens a circuit: the model waits
 *   base · 2^(failures in a row − 1), at most 30 minutes, or as long as the provider's Retry-After says (at most six hours).
 */
export const HALF_LIFE_MS = 3 * 24 * 60 * 60 * 1000;
const PRIOR_OK = 2;
const PRIOR_FAILED = 1;
const LATENCY_WEIGHT = 0.3;
const MAX_COOLDOWN_MS = 30 * 60 * 1000;
const MAX_RETRY_AFTER_MS = 6 * 60 * 60 * 1000;
const BASE_COOLDOWN_MS: Partial<Record<AttemptKind, number>> = { rate_limit: 30_000, outage: 20_000, timeout: 60_000 };
const NOT_FOUND_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/**
 * A model that never answered and refused twice is most likely no chat model at all (a PII extractor, a code-completion
 * model from a provider's list, 08.12.2026): it waits this long before one more try finds out.
 */
const UNPROVEN_REFUSAL_COOLDOWN_MS = 6 * 60 * 60 * 1000;
/** Refusals (half a failure each) after which an unproven model waits: two of them, with room for the decay between. */
const UNPROVEN_REFUSALS = 0.9;
const AUTH_COOLDOWN_MS = 60 * 60 * 1000;
/** An empty account is topped up by hand; until then its paid models wait, and every half hour one try finds out. */
const BILLING_COOLDOWN_MS = 30 * 60 * 1000;
/** The row of a provider as a whole: a refused key or an account-wide rate limit affects all its models. */
export const PROVIDER_ROW = "";
/** The row of a provider's free quota as a whole: a spent daily quota of free requests affects all its free models. */
export const FREE_ROW = ":free";
/** The row of a provider's paid models as a whole: an account without credit affects all of them, not its free ones. */
export const PAID_ROW = ":paid";
/** A daily quota is waited out to its reset, a little more than a day at most. */
const MAX_DAILY_WAIT_MS = 26 * 60 * 60 * 1000;

export type AttemptKind =
  | "ok"
  /** An answer without text or with tool arguments that are no JSON. */
  | "bad_output"
  | "rate_limit"
  | "outage"
  | "timeout"
  /** The key was refused: the whole provider waits. */
  | "auth"
  /** The account has no credit left (402, "Insufficient Balance"): its paid models wait, its free ones still answer. */
  | "billing"
  /** The provider does not know the model (renamed or retired). */
  | "not_found"
  /** The prompt was too long for this model. */
  | "context"
  /** The model cannot call tools. */
  | "no_tools"
  /** Any other refusal of the request. */
  | "rejected";

export interface AttemptOutcome {
  provider: string;
  model: string;
  kind: AttemptKind;
  status?: number;
  latencyMs?: number;
  firstTokenMs?: number | null;
  retryAfterMs?: number;
  /** A daily quota ran out: the model (or, with scope "free", every free model of the provider) waits until then. */
  until?: number;
  scope?: QuotaScope;
  /** The model costs nothing for this tenant (a refused credit then concerns the whole provider). */
  free?: boolean;
  /** The limit the provider named in a refusal for size (tokens per request or per minute). */
  limitTokens?: number;
  /** Estimated prompt size, to learn a context window from a refusal. */
  promptTokens?: number;
  /** The request offered tools. */
  withTools?: boolean;
  error?: string;
  at: number;
}

export interface ModelStats {
  provider: string;
  /** PROVIDER_ROW for the provider as a whole. */
  model: string;
  ok: number;
  failed: number;
  badOutput: number;
  latencyMs: number | null;
  firstTokenMs: number | null;
  streak: number;
  cooldownUntil: number | null;
  lastStatus: number | null;
  lastError: string | null;
  /** Smallest prompt (estimated tokens) the model refused as too long. */
  contextLimit: number | null;
  noTools: boolean;
  calls: number;
  updatedAt: number;
  /** Verdicts on finished work (QA), decaying with QUALITY_HALF_LIFE_MS: accepted, and sent back or failed. */
  good: number;
  bad: number;
  /** When the last verdict came; the decay of good and bad counts from here. */
  judgedAt: number | null;
}

export const statsKey = (provider: string, model: string) => `${provider}/${model}`;

export function emptyStats(provider: string, model: string, now: number): ModelStats {
  return { provider, model, ok: 0, failed: 0, badOutput: 0, latencyMs: null, firstTokenMs: null, streak: 0, cooldownUntil: null, lastStatus: null, lastError: null, contextLimit: null, noTools: false, calls: 0, updatedAt: now, good: 0, bad: 0, judgedAt: null };
}

/**
 * Quality learns slower than reliability: verdicts come per ticket, not per call, and a model does not get worse
 * overnight. Two weeks of half-life keep a month of tickets in view.
 */
export const QUALITY_HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;
/** How many verdicts the name's estimate is worth: after four real ones, evidence and estimate weigh the same. */
export const QUALITY_PRIOR_WEIGHT = 4;

/** What a verdict counts: a pass is good; work sent back is bad; handed to the owner or failed counts partly. */
export const VERDICT_WEIGHTS = {
  accepted: { good: 1, bad: 0 },
  rework: { good: 0, bad: 1 },
  owner: { good: 0, bad: 0.25 },
  failed: { good: 0, bad: 0.5 },
} as const;
export type Verdict = keyof typeof VERDICT_WEIGHTS;

/** The stats after one verdict on work the model did a share of (its part of the step's output). Pure. */
export function observeVerdict(previous: ModelStats, verdict: Verdict, share: number, at: number): ModelStats {
  const decay = previous.judgedAt === null ? 1 : 0.5 ** (Math.max(0, at - previous.judgedAt) / QUALITY_HALF_LIFE_MS);
  const weight = VERDICT_WEIGHTS[verdict];
  const part = Math.min(1, Math.max(0, share));
  return { ...previous, good: previous.good * decay + weight.good * part, bad: previous.bad * decay + weight.bad * part, judgedAt: at };
}

/**
 * Quality as a Beta posterior centred on the estimate from the name: α = k · q₀ + good, β = k · (1 − q₀) + bad.
 * Without verdicts it is the estimate; with many it is the share of accepted work.
 */
export function learnedQuality(stats: ModelStats | undefined, prior: number): number {
  const good = stats?.good ?? 0;
  const bad = stats?.bad ?? 0;
  return (QUALITY_PRIOR_WEIGHT * prior + good) / (QUALITY_PRIOR_WEIGHT + good + bad);
}

/** What a spent quota or credit holds back: the one model, the provider's free models, or its paid ones. */
export type QuotaScope = "model" | "free" | "paid";

/** The next time `hour`:00 UTC comes round. */
function nextUtcHour(now: number, hour: number): number {
  const at = new Date(now);
  at.setUTCHours(hour, 0, 0, 0);
  return at.getTime() > now ? at.getTime() : at.getTime() + 24 * 60 * 60 * 1000;
}

/**
 * A quota that counts per day, read from the provider's refusal, and when it resets. Waiting minutes for it only spends
 * one attempt of every following step on it (07.12.2026: OpenRouter's "free-models-per-day" and Gemini's daily free
 * tier took 7 of 12 attempts of a step). OpenRouter counts its free requests per account and resets at midnight UTC;
 * Google counts per project and model (the quotaId says "PerModel") and resets at midnight Pacific time, which is 08:00
 * UTC in winter and an hour earlier in summer: waiting to 08:00 is the safe side.
 */
export function dailyQuota(message: string, now = Date.now()): { until: number; scope: QuotaScope } | null {
  if (/free-models-per-day/i.test(message)) return { until: nextUtcHour(now, 0), scope: "free" };
  const quotaId = /"quotaId"\s*:\s*"([^"]+)"/.exec(message)?.[1];
  if (quotaId && /PerDay/i.test(quotaId)) return { until: nextUtcHour(now, 8), scope: /PerModel/i.test(quotaId) ? "model" : "free" };
  if (/requests?[ _-]per[ _-]day|per[ _-]day[ _-]limit|daily (?:request )?(?:limit|quota)/i.test(message)) return { until: nextUtcHour(now, 0), scope: "model" };
  return null;
}

/** Google names the wait in the body ("retryDelay": "34s") instead of a Retry-After header. */
function retryDelayMs(message: string): number | undefined {
  const seconds = Number(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(message)?.[1]);
  return Number.isFinite(seconds) ? seconds * 1000 : undefined;
}

/** Names what went wrong in a way routing can act on. */
export function classifyError(error: unknown, now = Date.now()): { kind: AttemptKind; status?: number; retryAfterMs?: number; until?: number; scope?: QuotaScope; limitTokens?: number } {
  if (error instanceof EmptyResponseError) return { kind: "bad_output" };
  const status = error instanceof ModelError ? error.status : undefined;
  let retryAfterMs = error instanceof ModelError ? error.retryAfterMs : undefined;
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  if (/timeout|timed out|aborted/i.test(message) && (status === undefined || status === 408)) return { kind: "timeout", status };
  // No credit left (07.12.2026: DeepSeek 402 "Insufficient Balance", OpenRouter 402 "exceed your available credits"). Read
  // as a refused request, two of them ended the step as "the request is at fault" before any other provider was asked.
  // OpenAI says the same with a 429 ("insufficient_quota"), which no waiting cures either. Not "check your plan and billing":
  // Gemini's ordinary free-tier 429 says that too.
  if (status === 402 || /insufficient[_ ](?:balance|quota|credits?|funds)|exceed your available credits/i.test(message)) return { kind: "billing", status, scope: "paid" };
  if (status === 401 || status === 403) return { kind: "auth", status };
  // 410: the provider retired the model (NVIDIA, Qwen3 Coder 480B, 07.12.2026); it is as gone as a 404.
  if (status === 404 || status === 410) return { kind: "not_found", status };
  if (status === 408 || status === 504) return { kind: "timeout", status };
  // The request is bigger than the model takes at once: its window, or the tokens the key may send per minute (Groq 413,
  // "Request too large ... tokens per minute (TPM): Limit 8000", 08.12.2026). The model is fine for smaller requests, and
  // the request is fine for bigger models: read as "refused", two of these ended the step for every other provider.
  if (status === 413 || /request too large/i.test(message)) {
    const limit = /\blimit:?\s*(\d{3,})/i.exec(message);
    return { kind: "context", status, ...(limit ? { limitTokens: Number(limit[1]) } : {}) };
  }
  // A quota of nought: this key may not use the model at all (Gemini's pro models in the free tier); waiting does not help.
  if (status === 429 && /\blimit:\s*0\b/.test(message)) return { kind: "not_found", status };
  if (status === 429) {
    const daily = dailyQuota(message, now);
    if (daily) return { kind: "rate_limit", status, retryAfterMs, ...daily };
    retryAfterMs ??= retryDelayMs(message);
    return { kind: "rate_limit", status, retryAfterMs };
  }
  if (status === undefined || status >= 500) return { kind: "outage", status, retryAfterMs };
  if (/context|too long|too many tokens|maximum.{0,40}tokens|token limit|prompt is too large|reduce the length/i.test(message)) return { kind: "context", status };
  // The provider checked the conversation we sent and found a message wrong (Mistral: "messages[24].tool_calls[0].function
  // .arguments must be a valid JSON object string"): the request is at fault, not the model. Read as "cannot use tools"
  // it held a strong model back for every later step (07.12.2026).
  if (/messages\[\d+\]|invalid argument/i.test(message)) return { kind: "rejected", status };
  if (/tool|function.?call/i.test(message)) return { kind: "no_tools", status };
  return { kind: "rejected", status };
}

/** The stats after one more attempt. Pure: the same inputs give the same row. */
export function observe(previous: ModelStats, outcome: AttemptOutcome): ModelStats {
  const now = outcome.at;
  const decay = 0.5 ** (Math.max(0, now - previous.updatedAt) / HALF_LIFE_MS);
  const next: ModelStats = {
    ...previous,
    ok: previous.ok * decay,
    failed: previous.failed * decay,
    badOutput: previous.badOutput * decay,
    calls: previous.calls + 1,
    lastStatus: outcome.status ?? (outcome.kind === "ok" ? 200 : previous.lastStatus),
    updatedAt: now,
  };
  const ewma = (old: number | null, value: number | null | undefined) =>
    value === undefined || value === null ? old : old === null ? value : old + LATENCY_WEIGHT * (value - old);

  switch (outcome.kind) {
    case "ok":
      next.ok += 1;
      next.streak = 0;
      next.cooldownUntil = null;
      next.lastError = null;
      next.latencyMs = ewma(previous.latencyMs, outcome.latencyMs);
      next.firstTokenMs = ewma(previous.firstTokenMs, outcome.firstTokenMs);
      // It answered a request with tools: an older refusal was about something else.
      if (outcome.withTools) next.noTools = false;
      break;
    case "bad_output":
      next.failed += 1;
      next.badOutput += 1;
      break;
    case "rate_limit":
    case "outage":
    case "timeout": {
      next.failed += 1;
      next.streak = previous.streak + 1;
      const backoff = Math.min((BASE_COOLDOWN_MS[outcome.kind] ?? 30_000) * 2 ** (next.streak - 1), MAX_COOLDOWN_MS);
      next.cooldownUntil = now + Math.max(backoff, Math.min(outcome.retryAfterMs ?? 0, MAX_RETRY_AFTER_MS));
      if (outcome.until) next.cooldownUntil = Math.max(next.cooldownUntil, Math.min(outcome.until, now + MAX_DAILY_WAIT_MS));
      break;
    }
    case "not_found":
      next.failed += 1;
      next.cooldownUntil = now + NOT_FOUND_COOLDOWN_MS;
      break;
    case "auth":
      next.failed += 1;
      next.cooldownUntil = now + AUTH_COOLDOWN_MS;
      break;
    case "billing":
      // The account's fault, not the model's: only the wait is learned.
      next.cooldownUntil = now + BILLING_COOLDOWN_MS;
      break;
    case "context":
      // Not the model's fault: only its window is learned.
      // The limit the provider named counts; without one, the size of the request that did not fit.
      if (outcome.limitTokens || outcome.promptTokens) next.contextLimit = Math.min(previous.contextLimit ?? Number.POSITIVE_INFINITY, outcome.limitTokens || outcome.promptTokens!);
      break;
    case "no_tools":
      next.noTools = true;
      break;
    case "rejected":
      // Could be the request's fault as much as the model's.
      next.failed += 0.5;
      if (previous.ok < 0.5 && next.failed >= UNPROVEN_REFUSALS) next.cooldownUntil = now + UNPROVEN_REFUSAL_COOLDOWN_MS;
      break;
  }
  if (outcome.kind !== "ok" && outcome.error) next.lastError = outcome.error.slice(0, 300);
  return next;
}

/** Mean of the reliability posterior. */
export function reliability(stats: ModelStats | undefined): number {
  const ok = PRIOR_OK + (stats?.ok ?? 0);
  return ok / (ok + PRIOR_FAILED + (stats?.failed ?? 0));
}

/** One draw from the reliability posterior (Thompson sampling): uncertain models sometimes rank high and get tried. */
export function sampleReliability(stats: ModelStats | undefined, random: () => number): number {
  return sampleBeta(PRIOR_OK + (stats?.ok ?? 0), PRIOR_FAILED + (stats?.failed ?? 0), random);
}

export function coolingDown(stats: ModelStats | undefined, now: number): boolean {
  return Boolean(stats?.cooldownUntil && stats.cooldownUntil > now);
}

/** Beta(a, b) from two Gamma draws. */
export function sampleBeta(a: number, b: number, random: () => number): number {
  const x = sampleGamma(a, random);
  const y = sampleGamma(b, random);
  return x + y > 0 ? x / (x + y) : 0.5;
}

/**
 * Marsaglia and Tsang (2000); for shape < 1 boosted by U^(1/shape). The rejection loop is bounded: a broken random
 * source (or a fixed one in a test) gets the mean instead of a hang.
 */
function sampleGamma(shape: number, random: () => number): number {
  if (shape < 1) return sampleGamma(shape + 1, random) * random() ** (1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let round = 0; round < 64; round += 1) {
    let x: number;
    let v: number;
    let tries = 0;
    do {
      x = normal(random);
      v = 1 + c * x;
      tries += 1;
    } while (v <= 0 && tries < 64);
    if (v <= 0) break;
    v = v ** 3;
    const u = random();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
  return shape;
}

function normal(random: () => number): number {
  // Box–Muller; 1 − u keeps the logarithm finite.
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

interface StatsRow {
  provider_id: string;
  model: string;
  ok: number;
  failed: number;
  bad_output: number;
  latency_ms: number | null;
  first_token_ms: number | null;
  streak: number;
  cooldown_until: number | null;
  last_status: number | null;
  last_error: string | null;
  context_limit: number | null;
  no_tools: number;
  calls: number;
  updated_at: number;
  good: number | null;
  bad: number | null;
  judged_at: number | null;
}

function fromRow(row: StatsRow): ModelStats {
  return {
    provider: row.provider_id,
    model: row.model,
    ok: Number(row.ok),
    failed: Number(row.failed),
    badOutput: Number(row.bad_output),
    latencyMs: row.latency_ms === null ? null : Number(row.latency_ms),
    firstTokenMs: row.first_token_ms === null ? null : Number(row.first_token_ms),
    streak: Number(row.streak),
    cooldownUntil: row.cooldown_until === null ? null : Number(row.cooldown_until),
    lastStatus: row.last_status,
    lastError: row.last_error,
    contextLimit: row.context_limit === null ? null : Number(row.context_limit),
    noTools: Number(row.no_tools) === 1,
    calls: Number(row.calls),
    updatedAt: Number(row.updated_at),
    good: Number(row.good ?? 0),
    bad: Number(row.bad ?? 0),
    judgedAt: row.judged_at === null || row.judged_at === undefined ? null : Number(row.judged_at),
  };
}

export async function loadModelStats(env: Env, tenantId: string): Promise<Map<string, ModelStats>> {
  const { results } = await env.DB.prepare("SELECT * FROM model_stats WHERE tenant_id = ?").bind(tenantId).all<StatsRow>();
  return new Map(results.map((row) => [statsKey(row.provider_id, row.model), fromRow(row)]));
}

/**
 * Writes the rows a call changed, in one batch. Two runs at the same moment may overwrite each other's last step:
 * acceptable for an estimate, and cheaper than a lock. Never throws: learning must not break a run.
 * The verdict columns (good, bad, judged_at) are set only on a new row: they belong to saveVerdicts, so a run that
 * loaded the stats before a verdict came in cannot write the old counts back.
 */
export async function saveModelStats(env: Env, tenantId: string, rows: ModelStats[]): Promise<void> {
  if (!rows.length) return;
  try {
    await env.DB.batch(
      rows.map((row) =>
        env.DB.prepare(
          `INSERT INTO model_stats (tenant_id, provider_id, model, ok, failed, bad_output, latency_ms, first_token_ms, streak, cooldown_until, last_status, last_error, context_limit, no_tools, calls, updated_at, good, bad, judged_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, provider_id, model) DO UPDATE SET ok = excluded.ok, failed = excluded.failed, bad_output = excluded.bad_output,
             latency_ms = excluded.latency_ms, first_token_ms = excluded.first_token_ms, streak = excluded.streak, cooldown_until = excluded.cooldown_until,
             last_status = excluded.last_status, last_error = excluded.last_error, context_limit = excluded.context_limit, no_tools = excluded.no_tools,
             calls = excluded.calls, updated_at = excluded.updated_at`,
        ).bind(
          tenantId, row.provider, row.model, row.ok, row.failed, row.badOutput,
          row.latencyMs === null ? null : Math.round(row.latencyMs), row.firstTokenMs === null ? null : Math.round(row.firstTokenMs),
          row.streak, row.cooldownUntil, row.lastStatus, row.lastError, row.contextLimit === null ? null : Math.round(row.contextLimit),
          row.noTools ? 1 : 0, row.calls, row.updatedAt, row.good, row.bad, row.judgedAt,
        ),
      ),
    );
  } catch (error) {
    console.error("model stats not saved", error instanceof Error ? error.message : error);
  }
}

/** Forgets what was learned about one model or all of a tenant (after a key change or on request). */
export async function resetModelStats(env: Env, tenantId: string, provider?: string): Promise<void> {
  // A new key changes what a provider answers, not how good its models' work is: the verdicts stay.
  if (provider)
    await env.DB.prepare(
      `UPDATE model_stats SET ok = 0, failed = 0, bad_output = 0, latency_ms = NULL, first_token_ms = NULL, streak = 0, cooldown_until = NULL,
         last_status = NULL, last_error = NULL, context_limit = NULL, no_tools = 0, calls = 0 WHERE tenant_id = ? AND provider_id = ?`,
    ).bind(tenantId, provider).run();
  else await env.DB.prepare("DELETE FROM model_stats WHERE tenant_id = ?").bind(tenantId).run();
}

/**
 * Writes the verdict columns only (feedback.ts), so a run's saveModelStats and this never overwrite each other's
 * columns. A new row starts with empty reliability.
 */
export async function saveVerdicts(env: Env, tenantId: string, rows: ModelStats[]): Promise<void> {
  if (!rows.length) return;
  await env.DB.batch(
    rows.map((row) =>
      env.DB.prepare(
        `INSERT INTO model_stats (tenant_id, provider_id, model, updated_at, good, bad, judged_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, provider_id, model) DO UPDATE SET good = excluded.good, bad = excluded.bad, judged_at = excluded.judged_at`,
      ).bind(tenantId, row.provider, row.model, row.updatedAt, row.good, row.bad, row.judgedAt),
    ),
  );
}
