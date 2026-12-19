import type { Env } from "../env.ts";
import { secret } from "../env.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { hasAccountReader, readAccount, type ProviderAccount } from "./accounts.ts";
import { AnthropicModel } from "./anthropic.ts";
import type { AliasTarget, CatalogModel, ModelConfig, ModelTarget, ProviderConfig } from "./config.ts";
import { DEFAULT_MODEL_CONFIG, DEFAULT_PAID_PRICE } from "./config.ts";
import { listModelDefaults, loadTenantKeys, type ModelDefault, type TenantKey } from "./credentials.ts";
import { OpenAICompatibleModel } from "./openai-compatible.ts";
import type { ChatRequest, ChatResult, ModelPort, Usage } from "./port.ts";
import { BUSY_MAX_MS, busyMessage, EmptyResponseError, ModelError, NO_CAPABLE_MODEL } from "./port.ts";
import { addUsage, billedCost, costOf, effectivePrice, type EffectivePrice, type ModelPrice } from "./pricing.ts";
import { WorkersAiModel } from "./workers-ai.ts";
import type { SubrequestBudget } from "../runtime/budget.ts";
import { estimateTokens, isFreeModel, profileOf } from "./capabilities.ts";
import { isChatModel } from "./discover.ts";
import { classifyError, coolingDown, emptyStats, FREE_ROW, learnedQuality, loadModelStats, observe, PAID_ROW, PROVIDER_ROW, reliability, saveModelStats, statsKey, type AttemptOutcome, type ModelStats } from "./health.ts";
import { ALIAS_PROFILES, DEFAULT_POLICY, loadRoutingPolicy, profileFor, type RoutingMode, type RoutingPolicy } from "./policy.ts";
import { BELOW_FLOOR, planRoute, PRIVATE_REASON, type Candidate, type CandidateSource, type PlannedTarget, type RouteNeed } from "./strategy.ts";

/** Marker in the attempts of a run: the target was left out because the content is private. The portal reads it. */
export const PRIVATE_BLOCK = PRIVATE_REASON;
/** Failures that concern a provider's account, not one model: two of them in a step and the provider is left out. */
const PROVIDER_WIDE = new Set<string>(["rate_limit", "outage"]);
/** Failures that pass by themselves; a step whose every attempt ended so waits instead of failing (port.ts, MODELS_BUSY). */
const PASSING = new Set<string>(["rate_limit", "outage", "timeout", "not_found"]);
/**
 * Failures that cost a provider its turn: after this many in a step, its further models wait until every other provider
 * had its turn (07.12.2026: seven of twelve attempts of a step went to Gemini, each a 429, and eight models of other
 * providers were never tried). A retired model or a refused request says nothing about the account and costs nothing.
 */
const TURN_ENDING = new Set<string>(["rate_limit", "outage", "timeout"]);
const FAILURES_PER_TURN = 2;
/** Marker of a free model left out because its provider's daily free quota is spent. */
const FREE_QUOTA_SPENT = "übersprungen (freies Tageskontingent des Anbieters aufgebraucht)";
/** Marker of a paid model left out because its provider's account has no credit left. */
const CREDIT_SPENT = "übersprungen (kein Guthaben mehr beim Anbieter)";

/** Why a step whose agent spent its budget waits: no free model may take it (RouteOptions.freeOnly). */
export const NO_FREE_MODEL = "Budget aufgebraucht, und kein kostenloses Modell kann diesen Schritt übernehmen.";

/** Reasons a model was left out before any call; in an error they are counted, not listed (one step listed 424 models). */
const SKIP_REASONS = [BELOW_FLOOR, "kostenpflichtig", "Kontext zu klein", "skipped (no credentials)", "übersprungen (Anbieter fiel in diesem Schritt aus)", FREE_QUOTA_SPENT, CREDIT_SPENT, PRIVATE_REASON];
/** Up to this many of one reason stay named, model by model. */
const NAMED_SKIPS = 3;

/**
 * The attempts of a step, short: every model that was called, word for word, and those left out counted by their
 * reason, with the first few named. Stored in full, the lists were a third of the dev database (38 of 126 MB,
 * 16.12.2026): one step leaves out some 350 models of OpenRouter.
 */
function sortAttempts(attempts: readonly string[]): { called: string[]; left: string[] } {
  const left = new Map<string, string[]>();
  const kept: string[] = [];
  for (const entry of attempts) {
    const reason = SKIP_REASONS.find((prefix) => entry.slice(entry.indexOf(": ") + 2).startsWith(prefix));
    if (reason) left.set(reason, [...(left.get(reason) ?? []), entry]);
    else kept.push(entry);
  }
  const counted = [...left].flatMap(([reason, entries]) => (entries.length <= NAMED_SKIPS ? entries : [`${entries.length} Modelle ${reason} (z. B. ${entries.slice(0, NAMED_SKIPS).map((entry) => entry.slice(0, entry.indexOf(": "))).join(", ")})`]));
  return { called: kept, left: counted };
}

/** As an error says them: what was called first. */
export function summarizeAttempts(attempts: readonly string[]): string {
  const { called, left } = sortAttempts(attempts);
  return [...called, ...left].join(" | ");
}

/** As a call of a model is recorded: in the order it happened, the model that answered last. */
export function recordedAttempts(attempts: readonly string[]): string[] {
  const { called, left } = sortAttempts(attempts);
  return [...left, ...called];
}
/** How long an automatic attempt waits for the provider to start answering before the next model gets the step. */
const AUTO_TIMEOUT_MS = 60_000;
const FREE_TIMEOUT_MS = 45_000;
/**
 * Simple steps ask free models first, whatever the tenant's mode (freeFirst). After this many free models failed in
 * one step a paid one answers, so a bad hour of the free tiers costs seconds and not the step.
 */
const FREE_FIRST_TRIES = 3;
/** The classes whose steps a free model can carry: lookups, summaries, small edits (ADR 0043). */
const FREE_FIRST_TIERS = new Set(["T0", "T1"]);
/** The role of the side calls without a ticket: reading the intent, summarising a thread. */
const FREE_FIRST_ALIAS = "worker-cheap";

export interface RouteOptions {
  /** Each external attempt takes one subrequest; without a budget nothing is counted. */
  budget?: SubrequestBudget;
  onDelta?: (text: string) => void;
  /**
   * What streamed of an attempt is void: the model failed or answered empty after it began, and another attempt
   * writes the step anew. Called only when something streamed; the listener drops the text it holds of the step.
   */
  onRestart?: () => void;
  /** Only providers that never train on content: set for private repositories. */
  privateContent?: boolean;
  /** A model chosen in the portal for this thread; tried first, the alias chain stays as fallback. */
  pinned?: PinnedModel;
  /** The model set for this agent (employee); tried after the thread's choice and before the tenant's role default. */
  preferred?: PinnedModel;
  /** The ticket's class (T0–T4, ADR 0043): raises or lowers the quality the automatic modes ask for. */
  tier?: string | null;
  /** A step of work with tools: no model below the role's quality floor (strategy.ts, RouteNeed.floor). */
  floor?: boolean;
  /**
   * Only models that cost nothing, whatever the tenant's mode: the step runs as in the free mode without a paid last
   * resort, and a paid model chosen for the thread or the employee is left out too. Set when a daily budget is spent:
   * the agent goes on without spending more (runtime/thread-runtime.ts).
   */
  freeOnly?: boolean;
  /**
   * Each model that failed in this step, as it happens. A step can try twelve models for minutes; without this the
   * live view showed "denkt" and nothing else, and nobody could tell a search for a free model from a dead run.
   */
  onAttempt?: (attempt: FailedAttempt) => void | Promise<void>;
}

/** One model of a step that did not answer, and what kind of failure it was (health.ts, AttemptKind). */
export interface FailedAttempt {
  provider: string;
  model: string;
  kind: string;
  status?: number;
}

/** How many models of the catalog may stand in for a manual chain whose own models are all below the floor. */
const FLOOR_RESCUE = 3;

export interface PinnedModel {
  provider: string;
  model: string;
}

/** Where a provider's key comes from: entered in the portal, a Worker secret of the owner, none needed, or missing. */
export type KeySource = "tenant" | "environment" | "builtin" | "none";

export interface CatalogEntry {
  id: string;
  label: string;
  shortLabel: string;
  kind: ProviderConfig["kind"];
  description: string | null;
  keyUrl: string | null;
  /** False while the provider's key is missing; the portal shows it greyed out. */
  available: boolean;
  keySource: KeySource;
  /** True when the provider may train on prompts; such models are blocked for private repositories. */
  trainsOnData: boolean;
  paid: boolean;
  /** A provider the tenant added itself (OpenAI-compatible base URL). */
  custom: boolean;
  canDiscover: boolean;
  /** Which of its models cost nothing: all, some (e.g. OpenRouter's ":free"), or none. */
  free: "all" | "some" | "none";
  /** False: never chosen automatically (own GPUs). */
  autoRoute: boolean;
  models: ({ id: string; label: string; note?: string; discovered?: boolean; free: boolean; quality: number } & ListedPrice)[];
}

/** What the platform learned about one model, for the portal. */
export interface HealthEntry {
  provider: string;
  providerLabel: string;
  /** Empty: the provider as a whole. */
  model: string;
  free: boolean;
  calls: number;
  /** Mean of the reliability posterior, 0–1. */
  reliability: number;
  latencyMs: number | null;
  firstTokenMs: number | null;
  cooldownUntil: number | null;
  lastStatus: number | null;
  lastError: string | null;
  contextLimit: number | null;
  noTools: boolean;
  /** The estimate from the model's name, 0–1. */
  qualityPrior: number;
  /** That estimate moved by the QA's verdicts on the model's work (ADR 0066, Nachtrag). */
  quality: number;
  /** Verdicts behind it, decayed: accepted and sent-back work, in shares of steps. */
  judged: { good: number; bad: number };
  updatedAt: number;
}

/** The order a role would try now, for the portal. */
export interface PreviewEntry {
  alias: string;
  targets: { provider: string; model: string; score: number | null; note: string; free: boolean }[];
  skipped: number;
}

export interface RoutedResult extends ChatResult {
  target: ModelTarget;
  /** The prices this call was billed with, and what it would have cost without the prompt cache. */
  price: EffectivePrice;
  costUsd: number;
  uncachedUsd: number;
  attempts: string[];
  /** Where the price came from (catalog, provider_default, paid_default, free) and the key (tenant, environment, builtin). */
  priceSource: PriceSource;
  keySource: KeySource;
}

/** reported: the provider's own bill for the call, not a price list. */
export type PriceSource = "catalog" | "provider_default" | "paid_default" | "free" | "reported";

/** Resolves an alias to providers and falls back along the configured chain, with the tenant's own keys and choices. */
export class ModelRouter {
  private constructor(
    private readonly env: Env,
    private readonly config: ModelConfig,
    private readonly tenantId: string,
    private readonly keys: Map<string, TenantKey>,
    private readonly defaults: ModelDefault[],
    /** How the tenant wants models chosen (ADR 0066). */
    readonly policy: RoutingPolicy,
    private readonly stats: Map<string, ModelStats>,
    private readonly random: () => number,
  ) {}

  static async load(env: Env, tenantId: string = OWNER_TENANT, options: { random?: () => number } = {}): Promise<ModelRouter> {
    const [override, keys, defaults, policy, stats] = await Promise.all([
      env.CONFIG.get<Partial<ModelConfig>>("models", "json").catch(() => null),
      loadTenantKeys(env, tenantId).catch((error) => {
        console.error("provider keys unavailable", error instanceof Error ? error.message : error);
        return new Map<string, TenantKey>();
      }),
      listModelDefaults(env, tenantId).catch(() => [] as ModelDefault[]),
      // Routing must work before the migration ran: the manual order and no learned stats.
      loadRoutingPolicy(env, tenantId).catch(() => ({ ...DEFAULT_POLICY })),
      loadModelStats(env, tenantId).catch(() => new Map<string, ModelStats>()),
    ]);
    return new ModelRouter(env, mergeConfig(override, keys), tenantId, keys, defaults, policy, stats, options.random ?? Math.random);
  }

  /** Providers and their offered models, for the portal's picker and the key settings. */
  catalog(): { providers: CatalogEntry[]; aliases: Record<string, AliasTarget[]>; defaults: ModelDefault[]; routing: RoutingPolicy } {
    const providers = Object.entries(this.config.providers).map(([id, provider]): CatalogEntry => {
      const curated = new Set((DEFAULT_MODEL_CONFIG.providers[id]?.models ?? []).map((model) => model.id));
      return {
        id,
        label: provider.label ?? id,
        shortLabel: provider.shortLabel ?? provider.label ?? id,
        kind: provider.kind,
        description: provider.description ?? null,
        keyUrl: provider.keyUrl ?? null,
        available: this.hasCredentials(id),
        keySource: this.keySource(id),
        trainsOnData: provider.trainsOnData !== false,
        paid: provider.paid === true,
        custom: !DEFAULT_MODEL_CONFIG.providers[id],
        canDiscover: provider.discoverModels === true,
        free: provider.free === "all" ? "all" : provider.free ? "some" : "none",
        autoRoute: provider.autoRoute !== false,
        models: (provider.models ?? []).map((model) => ({
          id: model.id,
          label: model.label,
          note: model.note,
          ...listedPrice(provider, model),
          discovered: curated.has(model.id) ? undefined : true,
          free: isFreeModel(provider, model.id),
          quality: Math.round(profileOf(id, provider, model, model.id).quality * 100) / 100,
        })),
      };
    });
    return { providers, aliases: this.config.aliases, defaults: this.defaults, routing: this.policy };
  }

  /** What was learned about each model, most used first. */
  health(): HealthEntry[] {
    const round = (value: number) => Math.round(value * 100) / 100;
    return [...this.stats.values()]
      .map((stats) => {
        const provider = this.config.providers[stats.provider];
        const whole = stats.model === PROVIDER_ROW || stats.model === FREE_ROW || stats.model === PAID_ROW;
        const prior = whole ? 0 : profileOf(stats.provider, provider, provider?.models.find((model) => model.id === stats.model), stats.model).quality;
        return {
          provider: stats.provider,
          providerLabel: provider?.label ?? stats.provider,
          model: stats.model,
          free: isFreeModel(provider, stats.model),
          calls: stats.calls,
          reliability: Math.round(reliability(stats) * 1000) / 1000,
          latencyMs: stats.latencyMs === null ? null : Math.round(stats.latencyMs),
          firstTokenMs: stats.firstTokenMs === null ? null : Math.round(stats.firstTokenMs),
          cooldownUntil: coolingDown(stats, Date.now()) ? stats.cooldownUntil : null,
          lastStatus: stats.lastStatus,
          lastError: stats.lastError,
          contextLimit: stats.contextLimit,
          noTools: stats.noTools,
          qualityPrior: round(prior),
          quality: whole ? 0 : round(learnedQuality(stats, prior)),
          judged: { good: round(stats.good), bad: round(stats.bad) },
          updatedAt: stats.updatedAt,
        };
      })
      .sort((a, b) => b.calls - a.calls);
  }

  /** The order each role would try right now, without exploration: what the settings page shows. */
  preview(limit = 6): PreviewEntry[] {
    return Object.keys({ ...ALIAS_PROFILES, ...this.config.aliases }).map((alias) => {
      const plan = this.plan(alias, { messages: [], tools: [{ name: "probe", description: "", parameters: {} }] }, {}, false);
      return {
        alias,
        targets: plan.targets.slice(0, limit).map((target) => ({ provider: target.provider, model: target.model, score: target.score === null ? null : Math.round(target.score * 1000) / 1000, note: target.note, free: target.free })),
        skipped: plan.skipped.length,
      };
    });
  }

  /** The order an alias would try, with the state of each provider, for the configuration view and the talk model. */
  chain(alias: string): { provider: string; providerLabel: string; model: string; available: boolean }[] {
    const targets = this.modeFor(alias, {}) === "manual" ? this.ordered(alias) : this.plan(alias, { messages: [] }, {}, false).targets;
    return targets.map((target) => ({
      provider: target.provider,
      providerLabel: this.config.providers[target.provider]?.label ?? target.provider,
      model: target.model,
      available: this.hasCredentials(target.provider),
    }));
  }

  /** True when the provider may evaluate prompts (or is unknown); such a provider never gets private content. */
  trainsOnData(providerId: string): boolean {
    return this.config.providers[providerId]?.trainsOnData !== false;
  }

  /** True when the pinned model's provider does not evaluate prompts (so private content may go to it). */
  keepsContentPrivate(pinned: PinnedModel): boolean {
    return this.offers(pinned) && this.config.providers[pinned.provider]?.trainsOnData === false;
  }

  /** True when the model is in the catalog and its provider has a key (or needs none). */
  usable(choice: PinnedModel): boolean {
    return this.offers(choice) && this.hasCredentials(choice.provider);
  }

  /** True when the provider exists and offers this model in the catalog. */
  offers(pinned: PinnedModel): boolean {
    return Boolean(this.config.providers[pinned.provider]?.models?.some((model) => model.id === pinned.model));
  }

  /**
   * Whether a model with a key, above the role's floor and allowed for this content, could answer the alias now. Asks no
   * model: the placement uses it to decide whether a ticket may leave a held-back plan for the API (nodes/placement.ts).
   */
  canServe(alias: string, options: RouteOptions = {}): boolean {
    // Planned as a step of work with tools, so the role's floor holds (strategy.ts). The plan keeps targets without a
    // key (chat() reports them as skipped); only one that could be called counts.
    const work = { messages: [], tools: [{ name: "probe", description: "", parameters: { type: "object" } }] };
    return this.plan(alias, work, { ...options, floor: true }, false).targets.some((target) => this.hasCredentials(target.provider) && this.port(target.provider, target.model)?.available() === true);
  }

  /**
   * Starts the GPU behind a model that has its own endpoint (Modal) without waiting for it. A cold start
   * takes longer than the 100 s Cloudflare allows a request, so the first message would otherwise fail
   * and fall back to another provider. The request only needs to arrive; it is not awaited for long.
   */
  async warmUp(pinned: PinnedModel): Promise<void> {
    const provider = this.config.providers[pinned.provider];
    const baseUrl = provider?.models?.find((model) => model.id === pinned.model)?.baseUrl;
    if (!baseUrl || !this.hasCredentials(pinned.provider)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      await fetch(`${baseUrl.replace(/\/v1$/, "")}/health`, { signal: controller.signal });
    } catch {
      // Expected: the request is cut off on purpose while the container boots.
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Answers one step: plans the order (models/strategy.ts), tries the models in it, and learns from every attempt
   * (models/health.ts). Manual mode keeps the configured order and only moves models that are waiting out a rate limit
   * to the back; the automatic modes rank every usable model and stop after the policy's number of attempts.
   */
  async chat(alias: string, request: Omit<ChatRequest, "model">, options: RouteOptions = {}): Promise<RoutedResult> {
    const mode = this.modeFor(alias, options);
    const auto = mode !== "manual";
    // Cheap first: a simple step, or a tenant in free mode that allows the paid last resort (ADR 0083). After
    // FREE_FIRST_TRIES failed free models a paid one answers; without the cap the attempts ran out on free ones first.
    const freeFirst = this.freeFirst(alias, options) || this.cheapFirst(options);
    let freeTried = 0;
    const plan = this.plan(alias, request, options, this.policy.explore);
    const attempts: string[] = plan.skipped.map((entry) => `${entry.provider}/${entry.model}: ${entry.reason}`);
    // Spent budget and no free model that may take the step: it waits for the longest pause, by then a free quota may be
    // back or the day over (the budget then lets paid models answer again). Waiting is not failing (port.ts, MODELS_BUSY).
    const noFreeModel = () => new ModelError(busyMessage(alias, BUSY_MAX_MS, `${NO_FREE_MODEL} ${summarizeAttempts(attempts)}`), "router", 503);
    if (!plan.targets.length && options.freeOnly) throw noFreeModel();
    if (!plan.targets.length) {
      if (!plan.skipped.length) throw new ModelError(`Unknown model alias "${alias}"`, "router", 400);
      if (options.privateContent && plan.skipped.some((entry) => entry.reason === PRIVATE_BLOCK)) {
        throw new ModelError(`Dieses Projekt ist privat: Es darf nur ein Modell ohne Datenauswertung antworten (z. B. Claude, OpenAI, Workers AI oder Modal), und keines davon ist für diese Rolle eingetragen. ${summarizeAttempts(attempts)}`, "router", 400);
      }
      if (plan.skipped.some((entry) => entry.reason.startsWith(BELOW_FLOOR))) {
        throw new ModelError(`${NO_CAPABLE_MODEL} für "${alias}": Jedes Modell mit Schlüssel liegt ${BELOW_FLOOR}. ${summarizeAttempts(attempts)}`, "router", 503);
      }
      throw new ModelError(`Kein Modell für "${alias}" im Modus ${mode}. ${summarizeAttempts(attempts)}`, "router", 400);
    }

    const need = this.need(alias, request, options);
    const effort = request.effort ?? (auto ? need.profile.effort : undefined);
    const outcomes: AttemptOutcome[] = [];
    const failuresByProvider = new Map<string, number>();
    const blocked = new Set<string>();
    const refusedBy = new Set<string>();
    const failedKinds: string[] = [];
    const triedKeys: string[] = [];
    // Breadth first: a provider that failed FAILURES_PER_TURN times waits with its other models for a second round.
    const queue = [...plan.targets];
    const secondRound: PlannedTarget[] = [];
    const failuresInTurn = new Map<string, number>();
    const freeQuotaSpent = new Set<string>();
    const creditSpent = new Set<string>();
    let inSecondRound = false;
    let tried = 0;
    let lastError: unknown;
    for (;;) {
      if (!queue.length && !inSecondRound && secondRound.length) {
        queue.push(...secondRound.splice(0));
        inSecondRound = true;
      }
      const target = queue.shift();
      if (!target) break;
      if (auto && tried >= this.policy.maxAttempts) {
        attempts.push(`${queue.length + secondRound.length + 1} weitere nicht versucht (höchstens ${this.policy.maxAttempts} Versuche je Schritt)`);
        break;
      }
      if (freeFirst && target.free && freeTried >= FREE_FIRST_TRIES && [...queue, ...secondRound].some((other) => !other.free)) {
        attempts.push(`${target.provider}/${target.model}: nicht versucht (${FREE_FIRST_TRIES} freie Modelle fielen aus, ein bezahltes antwortet)`);
        continue;
      }
      if (blocked.has(target.provider)) {
        attempts.push(`${target.provider}/${target.model}: übersprungen (Anbieter fiel in diesem Schritt aus)`);
        continue;
      }
      if (target.free && freeQuotaSpent.has(target.provider)) {
        attempts.push(`${target.provider}/${target.model}: ${FREE_QUOTA_SPENT}`);
        continue;
      }
      if (!target.free && creditSpent.has(target.provider)) {
        attempts.push(`${target.provider}/${target.model}: ${CREDIT_SPENT}`);
        continue;
      }
      if (auto && !inSecondRound && (failuresInTurn.get(target.provider) ?? 0) >= FAILURES_PER_TURN) {
        secondRound.push(target);
        continue;
      }
      let discarded: Usage | undefined;
      const port = this.hasCredentials(target.provider) ? this.port(target.provider, target.model) : undefined;
      if (!port?.available()) {
        attempts.push(`${target.provider}/${target.model}: skipped (no credentials)`);
        continue;
      }
      tried += 1;
      if (target.free) freeTried += 1;
      if (port.external) options.budget?.take();
      const provider = this.config.providers[target.provider];
      const timeoutMs = provider?.autoRoute === false ? undefined : mode === "free" ? FREE_TIMEOUT_MS : AUTO_TIMEOUT_MS;
      const call = { ...request, model: target.model, effort, timeoutMs };
      const started = Date.now();
      let firstToken: number | null = null;
      let streamed = false;
      const onDelta = options.onDelta
        ? (text: string) => {
            firstToken ??= Date.now() - started;
            if (text) streamed = true;
            options.onDelta?.(text);
          }
        : undefined;
      const restart = () => {
        if (!streamed) return;
        streamed = false;
        options.onRestart?.();
      };
      try {
        const result = await port.chat(call, onDelta).catch(async (error: unknown) => {
          // One more try of the same model after an empty answer; anything else goes to the next target.
          if (!(error instanceof EmptyResponseError)) throw error;
          attempts.push(`${target.provider}/${target.model}: ${error.message.slice(0, 200)}, erneut`);
          if (port.external) options.budget?.take();
          discarded = error.usage;
          restart();
          // Cut off while thinking: the second try gets room for the answer as well.
          const maxTokens = error.lengthLimited ? Math.min((request.maxTokens ?? 8_192) * 3, 32_768) : request.maxTokens;
          return port.chat({ ...call, maxTokens }, onDelta);
        });
        attempts.push(`${target.provider}/${target.model}: ok`);
        const broken = (result.message.toolCalls ?? []).some((toolCall) => !isJson(toolCall.arguments));
        outcomes.push({ provider: target.provider, model: target.model, kind: broken ? "bad_output" : "ok", latencyMs: Date.now() - started, firstTokenMs: firstToken, withTools: need.withTools, at: Date.now() });
        await this.learn(outcomes);
        const usage = addUsage(result.usage, discarded);
        const modelTarget = this.target(target);
        const price = effectivePrice(modelTarget, result.usage.inputTokens);
        const { reported, ...cost } = billedCost(usage, costOf(usage, price));
        const priceSource = reported ? "reported" : priceSourceOf(provider, provider?.models?.find((model) => model.id === target.model), modelTarget);
        return { ...result, usage, target: modelTarget, price, ...cost, attempts: recordedAttempts(attempts), priceSource, keySource: this.keySource(target.provider) };
      } catch (error) {
        lastError = error;
        restart();
        const message = error instanceof Error ? error.message : String(error);
        attempts.push(`${target.provider}/${target.model}: ${message.slice(0, 200)}`);
        const classified = classifyError(error);
        failedKinds.push(classified.kind);
        triedKeys.push(statsKey(target.provider, target.model));
        outcomes.push({ provider: target.provider, model: target.model, ...classified, free: target.free, latencyMs: Date.now() - started, promptTokens: need.promptTokens, withTools: need.withTools, error: message, at: Date.now() });
        // Reported, never in the way: a listener that fails does not end the search for a model.
        await Promise.resolve(options.onAttempt?.({ provider: target.provider, model: target.model, kind: classified.kind, status: classified.status })).catch(() => undefined);
        // A refused key fails for every model of the provider.
        if (classified.kind === "auth") blocked.add(target.provider);
        // A spent daily quota of free requests fails for every free model of the provider until it resets.
        if (classified.scope === "free") freeQuotaSpent.add(target.provider);
        // An account without credit fails for every paid model of the provider; a free one may still answer.
        if (classified.kind === "billing") {
          if (target.free) blocked.add(target.provider);
          else creditSpent.add(target.provider);
        }
        if (TURN_ENDING.has(classified.kind)) failuresInTurn.set(target.provider, (failuresInTurn.get(target.provider) ?? 0) + 1);
        if (auto) {
          // Two failures of one provider in one step: its account is likely exhausted; the others get the attempts. Only a
          // failure of the account counts: a retired or slow model says nothing about the next one (07.12.2026: a timeout
          // and a 410 of NVIDIA kept Kimi K2 from being tried at all).
          if (PROVIDER_WIDE.has(classified.kind) && !(classified.kind === "rate_limit" && provider?.limitsPerModel)) {
            const failures = (failuresByProvider.get(target.provider) ?? 0) + 1;
            failuresByProvider.set(target.provider, failures);
            if (failures >= 2) blocked.add(target.provider);
          }
          // Two providers refusing the same request: the request is at fault, not the models. Only a model that has
          // answered before is a witness: one from a provider's list that never did may be no chat model at all, and two
          // of those ended the step before a capable model was asked (08.12.2026).
          if (classified.kind === "rejected" && (this.stats.get(statsKey(target.provider, target.model))?.ok ?? 0) >= 0.5) refusedBy.add(target.provider);
          if (refusedBy.size >= 2) break;
        } else if (classified.kind === "rejected" && error instanceof ModelError && !error.retryable) {
          break;
        }
      }
    }
    await this.learn(outcomes);
    // Nothing was tried at all: no key for any model that may take the step.
    if (!tried && options.freeOnly) throw noFreeModel();
    if (!tried) throw new ModelError(`${NO_CAPABLE_MODEL} für "${alias}": Für kein zulässiges Modell ist ein Schlüssel hinterlegt. ${summarizeAttempts(attempts)}`, "router", 503);
    // Only limits, outages and timeouts: the models are busy, not unable. The step can wait until the first is free again.
    // An empty account does not pass by itself, but it does not make the others unable either: it is left out of the count.
    const counted = failedKinds.filter((kind) => kind !== "billing");
    if (counted.length && counted.every((kind) => PASSING.has(kind)) && counted.some((kind) => kind !== "not_found")) {
      const now = Date.now();
      const free = triedKeys.map((key) => this.stats.get(key)?.cooldownUntil ?? 0).filter((until) => until > now);
      throw new ModelError(busyMessage(alias, free.length ? Math.min(...free) - now : 0, summarizeAttempts(attempts)), "router", 503);
    }
    throw new ModelError(`All models for "${alias}" failed. ${summarizeAttempts(attempts)}`, "router", lastError instanceof ModelError ? lastError.status : undefined);
  }

  /**
   * The tenant's mode, or the free mode when only free models may answer (RouteOptions.freeOnly) or the step is simple
   * enough to ask them first (freeFirst).
   */
  private modeFor(alias: string, options: RouteOptions): RoutingMode {
    return options.freeOnly || this.freeFirst(alias, options) ? "free" : this.policy.mode;
  }

  /**
   * A simple step asks the free models first and a paid one only after they failed: a ticket of class T0 or T1, or a
   * side call of the cheap role. The owner's own choices stand: a model picked for the thread, the employee or the
   * role is asked as chosen, and a tenant in free mode keeps its own setting for the paid last resort.
   */
  private freeFirst(alias: string, options: RouteOptions): boolean {
    if (options.freeOnly || this.policy.mode === "free" || options.pinned || options.preferred) return false;
    if (this.defaults.some((entry) => entry.alias === alias)) return false;
    return options.tier ? FREE_FIRST_TIERS.has(options.tier) : alias === FREE_FIRST_ALIAS;
  }

  /** Free mode with the paid last resort: free models first, but only FREE_FIRST_TRIES of them before a paid one. */
  private cheapFirst(options: RouteOptions): boolean {
    return !options.freeOnly && this.policy.mode === "free" && this.policy.paidFallback;
  }

  /** The order of this step. */
  private plan(alias: string, request: Pick<ChatRequest, "messages" | "tools">, options: RouteOptions, explore: boolean) {
    const candidates = this.candidates(alias, options);
    return planRoute({
      mode: this.modeFor(alias, options),
      // A paid model chosen for the thread is exempt from the free mode; with a spent budget it is not.
      candidates: options.freeOnly ? candidates.filter((candidate) => candidate.free || candidate.source !== "pinned") : candidates,
      stats: this.stats,
      need: this.need(alias, request, options),
      paidFallback: options.freeOnly ? false : this.freeFirst(alias, options) || this.policy.paidFallback,
      explore,
      now: Date.now(),
      random: this.random,
    });
  }

  private need(alias: string, request: Pick<ChatRequest, "messages" | "tools">, options: RouteOptions): RouteNeed {
    const texts = request.messages.flatMap((message) => [message.content, ...(message.toolCalls ?? []).map((call) => call.arguments)]);
    const tools = (request.tools ?? []).map((tool) => JSON.stringify(tool));
    return {
      profile: profileFor(alias, this.policy.priority, options.tier),
      withTools: Boolean(request.tools?.length),
      promptTokens: estimateTokens([...texts, ...tools]),
      privateContent: options.privateContent === true,
      floor: options.floor === true,
    };
  }

  /**
   * Who may answer: the thread's and the employee's choice first; then, in manual mode, the role's default and the
   * built-in chain; in the automatic modes the chain and every model of every provider with a key.
   */
  private candidates(alias: string, options: RouteOptions): Candidate[] {
    const explicit: [PinnedModel | undefined, CandidateSource][] = [[options.pinned, "pinned"], [options.preferred, "preferred"]];
    const list = explicit.filter(([choice]) => choice && this.offers(choice)).map(([choice, source]) => this.candidate(choice!, source));
    if (this.modeFor(alias, options) === "manual") {
      const chosen = this.defaults.find((entry) => entry.alias === alias);
      const chain = this.ordered(alias).map((target) => this.candidate(target, chosen && sameTarget(target, chosen) ? "default" : "chain"));
      return [...list, ...chain, ...(options.floor ? this.rescue(alias, options, chain) : [])];
    }
    const chain = (this.config.aliases[alias] ?? []).filter((target) => this.hasCredentials(target.provider)).map((target) => this.candidate(target, "chain"));
    const catalog = Object.entries(this.config.providers)
      .filter(([id, provider]) => provider.autoRoute !== false && this.hasCredentials(id))
      // A list stored before a filter existed can still hold non-chat ids; they never become candidates.
      .flatMap(([id, provider]) => (provider.models ?? []).filter((model) => isChatModel(model.id)).map((model) => this.candidate({ provider: id, model: model.id }, "catalog")));
    return [...list, ...chain, ...catalog];
  }

  /**
   * A step of work in manual mode whose chain may run dry above the floor (no key for the strong models, the rest too
   * weak): the strongest models of the catalog that have a key and reach the floor stand in after the chain, at most
   * FLOOR_RESCUE of them. Better a capable model the owner did not list than a weak one that loops.
   */
  private rescue(alias: string, options: RouteOptions, chain: Candidate[]): Candidate[] {
    const floor = profileFor(alias, this.policy.priority, options.tier).minQuality;
    const listed = new Set(chain.map((candidate) => statsKey(candidate.provider, candidate.model)));
    return Object.entries(this.config.providers)
      .filter(([id, provider]) => provider.autoRoute !== false && this.hasCredentials(id))
      .flatMap(([id, provider]) => (provider.models ?? []).filter((model) => isChatModel(model.id)).map((model) => this.candidate({ provider: id, model: model.id }, "catalog")))
      .filter((candidate) => !listed.has(statsKey(candidate.provider, candidate.model)) && candidate.profile.tools)
      .map((candidate) => ({ candidate, quality: learnedQuality(this.stats.get(statsKey(candidate.provider, candidate.model)), candidate.profile.quality) }))
      .filter((entry) => entry.quality >= floor)
      .sort((a, b) => b.quality - a.quality)
      .slice(0, FLOOR_RESCUE)
      .map((entry) => entry.candidate);
  }

  private candidate(choice: PinnedModel, source: CandidateSource): Candidate {
    const provider = this.config.providers[choice.provider];
    const entry = provider?.models?.find((model) => model.id === choice.model);
    return {
      provider: choice.provider,
      model: choice.model,
      free: isFreeModel(provider, choice.model),
      price: priceOf(provider, entry, choice.model),
      profile: profileOf(choice.provider, provider, entry, choice.model),
      trainsOnData: this.trainsOnData(choice.provider),
      source,
    };
  }

  /** Folds the attempts into the stats, in memory for the next step and in the database for the next run. */
  private async learn(outcomes: AttemptOutcome[]): Promise<void> {
    if (!outcomes.length) return;
    const changed = new Map<string, ModelStats>();
    for (const outcome of outcomes.splice(0)) {
      const rows = [outcome.kind === "auth" ? PROVIDER_ROW : outcome.model];
      // The provider's free quota as a whole: the next steps leave all its free models out until it resets (strategy.ts).
      if (outcome.scope === "free") rows.push(FREE_ROW);
      // An account without credit: the next steps leave its paid models out for a while (strategy.ts). A free model that
      // got the refusal holds back the whole provider.
      if (outcome.kind === "billing") rows.splice(0, 1, outcome.free ? PROVIDER_ROW : PAID_ROW);
      for (const model of rows) {
        const key = statsKey(outcome.provider, model);
        const next = observe(changed.get(key) ?? this.stats.get(key) ?? emptyStats(outcome.provider, model, outcome.at), { ...outcome, model });
        changed.set(key, next);
        this.stats.set(key, next);
      }
    }
    await saveModelStats(this.env, this.tenantId, [...changed.values()]);
  }

  /** The tenant's chosen model for this alias first, then the built-in chain. */
  private ordered(alias: string): ModelTarget[] {
    const chain = (this.config.aliases[alias] ?? []).map((target) => this.target(target));
    const chosen = this.defaults.find((entry) => entry.alias === alias);
    if (!chosen || !this.offers(chosen)) return chain;
    return [this.target(chosen), ...chain.filter((target) => !sameTarget(target, chosen))];
  }

  private target(pinned: PinnedModel): ModelTarget {
    const provider = this.config.providers[pinned.provider];
    const entry = provider?.models?.find((model) => model.id === pinned.model);
    return { provider: pinned.provider, model: pinned.model, ...priceOf(provider, entry, pinned.model) };
  }

  private keySource(providerId: string): KeySource {
    const provider = this.config.providers[providerId];
    if (!provider) return "none";
    if (provider.kind === "workers-ai" || !provider.apiKeySecret) return "builtin";
    if (this.keys.has(providerId)) return "tenant";
    // The owner's Worker secrets are the owner's bill: other tenants never use them.
    if (this.tenantId === OWNER_TENANT && secret(this.env, provider.apiKeySecret)) return "environment";
    return "none";
  }

  private apiKey(providerId: string): string | undefined {
    const provider = this.config.providers[providerId];
    if (!provider?.apiKeySecret) return undefined;
    return this.keys.get(providerId)?.apiKey ?? (this.tenantId === OWNER_TENANT ? secret(this.env, provider.apiKeySecret) : undefined);
  }

  /** What providers with a key say about their own account (credit left, spent); one entry per provider that can tell. */
  async accounts(): Promise<{ providerId: string; account: ProviderAccount | null; error: string | null }[]> {
    const ids = Object.keys(this.config.providers).filter((id) => hasAccountReader(id) && this.hasCredentials(id));
    return Promise.all(ids.map(async (providerId) => ({ providerId, ...(await readAccount(providerId, this.apiKey(providerId) ?? "")) })));
  }

  private hasCredentials(providerId: string): boolean {
    const provider = this.config.providers[providerId];
    if (!provider) return false;
    if (provider.enabledVar && secret(this.env, provider.enabledVar) !== "true") return false;
    return this.keySource(providerId) !== "none";
  }

  private port(providerId: string, model?: string): ModelPort | undefined {
    const provider: ProviderConfig | undefined = this.config.providers[providerId];
    if (!provider) return undefined;
    if (provider.kind === "workers-ai") return new WorkersAiModel(this.env.AI);
    const apiKey = this.apiKey(providerId);
    if (provider.kind === "anthropic") return new AnthropicModel(apiKey);

    // A model with its own endpoint (Modal) is called there directly, never through the gateway.
    const ownUrl = provider.models?.find((entry) => entry.id === model)?.baseUrl;
    const viaGateway = !ownUrl && this.env.MODEL_VIA_GATEWAY === "true" && provider.gatewayPath && this.env.CF_ACCOUNT_ID;
    const baseUrl = ownUrl ?? (viaGateway
      ? `https://gateway.ai.cloudflare.com/v1/${this.env.CF_ACCOUNT_ID}/${this.env.AI_GATEWAY_ID}/${provider.gatewayPath}`
      : provider.baseUrl);
    if (!baseUrl) return undefined;
    const shortToolCallIds = provider.shortToolCallIds || provider.models?.find((entry) => entry.id === model)?.shortToolCallIds;
    return new OpenAICompatibleModel(providerId, baseUrl, apiKey, {}, { shortToolCallIds, reasoningEffort: provider.reasoningEffort, reasoningStyle: provider.reasoningStyle, thoughtSignatures: provider.thoughtSignatures, autoToolChoiceOnly: provider.autoToolChoiceOnly, reportsCost: provider.reportsCost });
  }
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text || "{}");
    return true;
  } catch {
    return false;
  }
}

function sameTarget(target: AliasTarget, other: PinnedModel | undefined): boolean {
  return Boolean(other) && target.provider === other?.provider && target.model === other?.model;
}

/** Where a target's price comes from; alias chains carry their own price, which counts as catalog. */
export function priceSourceOf(provider: ProviderConfig | undefined, model: CatalogModel | undefined, target: ModelTarget): PriceSource {
  if (isFreeModel(provider, model?.id ?? target.model)) return "free";
  if (model?.inputUsdPerM !== undefined && model.outputUsdPerM !== undefined) return model.inputUsdPerM || model.outputUsdPerM ? "catalog" : "free";
  if (!model && (target.inputUsdPerM || target.outputUsdPerM)) return "catalog";
  if (provider?.unknownModelPrice) return "provider_default";
  if (provider?.paid) return "paid_default";
  return "free";
}

/** Known price, or for a paid provider the deliberately high default, so the daily budget also limits unknown models. */
export function priceOf(provider: ProviderConfig | undefined, model: CatalogModel | undefined, modelId: string | undefined = model?.id): ModelPrice {
  // A free tier or a ":free" model costs nothing, whatever the provider's list says about its other models.
  if (modelId !== undefined && isFreeModel(provider, modelId)) return { inputUsdPerM: 0, outputUsdPerM: 0 };
  if (model?.inputUsdPerM !== undefined && model.outputUsdPerM !== undefined) {
    const { inputUsdPerM, outputUsdPerM, cacheReadUsdPerM, cacheWriteUsdPerM, offPeak, longContext } = model;
    return {
      inputUsdPerM,
      outputUsdPerM,
      ...(cacheReadUsdPerM === undefined ? {} : { cacheReadUsdPerM }),
      ...(cacheWriteUsdPerM === undefined ? {} : { cacheWriteUsdPerM }),
      ...(offPeak ? { offPeak } : {}),
      ...(longContext ? { longContext } : {}),
    };
  }
  if (provider?.unknownModelPrice) return { ...provider.unknownModelPrice };
  return provider?.paid ? { ...DEFAULT_PAID_PRICE } : { inputUsdPerM: 0, outputUsdPerM: 0 };
}

export interface ListedPrice {
  /** List price; null when unknown (a paid provider then counts with a deliberately high one). */
  inputUsdPerM: number | null;
  outputUsdPerM: number | null;
  cacheReadUsdPerM: number | null;
  /** Share of the list price outside of peak hours; null when the hour does not matter. */
  offPeakFactor: number | null;
  priceSource: PriceSource;
}

/** The price as the settings show it. */
function listedPrice(provider: ProviderConfig, model: CatalogModel): ListedPrice {
  const price = priceOf(provider, model);
  const priceSource = priceSourceOf(provider, model, { provider: "", model: model.id, ...price });
  const known = priceSource === "catalog" || priceSource === "free";
  return {
    inputUsdPerM: known ? price.inputUsdPerM : null,
    outputUsdPerM: known ? price.outputUsdPerM : null,
    cacheReadUsdPerM: known ? (price.cacheReadUsdPerM ?? null) : null,
    offPeakFactor: known ? (price.offPeak?.factor ?? null) : null,
    priceSource,
  };
}

/**
 * Built-in providers, the KV override, the tenant's own providers and the models its keys may use. Curated models
 * come first; models a key listed are added after them, so a key unlocks the provider's whole range.
 */
export function mergeConfig(override: Partial<ModelConfig> | null, keys: Map<string, TenantKey>): ModelConfig {
  const providers: Record<string, ProviderConfig> = { ...DEFAULT_MODEL_CONFIG.providers, ...override?.providers };
  for (const key of keys.values()) {
    const existing = providers[key.providerId];
    const base: ProviderConfig | undefined =
      existing ??
      (key.baseUrl
        ? {
            kind: "openai-compatible",
            label: key.label ?? key.providerId,
            shortLabel: key.label ?? key.providerId,
            description: "Eigener, OpenAI-kompatibler Anbieter.",
            baseUrl: key.baseUrl,
            apiKeySecret: `TENANT_KEY_${key.providerId}`,
            trainsOnData: key.trainsOnData !== false,
            paid: true,
            discoverModels: true,
            models: [],
          }
        : undefined);
    if (!base) continue;
    const known = new Set(base.models.map((model) => model.id));
    // A model the provider's list described brings its window, its tools and its price along (discover.ts); one it
    // only named is estimated from its name, as before.
    const discovered = (key.models ?? []).filter((id) => !known.has(id)).map((id) => ({ id, label: id, ...key.modelFacts?.[id] }));
    // The owner said this key is on a free tier (or that it is not): that decides price and the free mode for this tenant.
    const tier: Partial<ProviderConfig> = key.freeTier === true ? { free: "all", paid: false } : key.freeTier === false ? { free: undefined, paid: true } : {};
    providers[key.providerId] = { ...base, ...tier, models: [...base.models, ...discovered] };
  }
  return { providers, aliases: { ...DEFAULT_MODEL_CONFIG.aliases, ...override?.aliases } };
}
