import type { ModelPrice, OffPeak } from "./pricing.ts";

/**
 * Which provider and model serve each alias. Agents only know aliases. The first target is
 * primary; the rest are fallbacks, tried in order on rate limits or outages.
 *
 * Override without a deploy: put a JSON object of the same shape under the KV key `models`.
 */
export interface AliasTarget {
  /** A key of `providers` below. */
  provider: string;
  model: string;
}

/** A target with the price of its catalog entry; prices stand only there. */
export interface ModelTarget extends AliasTarget, ModelPrice {}

/** A model the portal offers in its picker. */
export interface CatalogModel extends Partial<ModelPrice> {
  id: string;
  label: string;
  /** Own endpoint for this model, when a provider serves each model separately (Modal). */
  baseUrl?: string;
  /** Shown next to the name in the portal, e.g. cost or cold start. */
  note?: string;
  /** The model only accepts tool-call ids of exactly nine letters/digits (Mistral); ids are rewritten on the way out. */
  shortToolCallIds?: boolean;
  /** Context window in tokens, where known; automatic routing leaves the model out for longer prompts. */
  context?: number;
  /** Quality from 0 to 1 instead of the estimate from the name (models/capabilities.ts). */
  quality?: number;
  /** False: the model cannot call tools; automatic routing keeps it to answers without tools. */
  tools?: boolean;
}

/**
 * Which models of a provider cost nothing: all of them (a free tier such as NVIDIA's API catalog or Workers AI's daily
 * allotment), those whose id ends in a suffix (OpenRouter's ":free"), or a named few (Z.ai's flash models). Free decides
 * the price (0 $) and whether the automatic free mode may use the model. A price of 0 alone is not free: Modal's own GPUs
 * bill per second.
 */
export type FreeRule = "all" | { suffix: string } | { ids: readonly string[] };

export interface ProviderConfig {
  /** Which adapter speaks to it: the OpenAI chat format, Anthropic's Messages API, or the Workers AI binding. */
  kind: "openai-compatible" | "anthropic" | "workers-ai";
  /** Name shown in the portal. */
  label: string;
  /** Models offered for manual choice; aliases may use others. */
  models: CatalogModel[];
  /** Base URL without /chat/completions. `{gateway}` is replaced when MODEL_VIA_GATEWAY is on. */
  baseUrl?: string;
  /** Provider path behind the Cloudflare AI Gateway, used instead of baseUrl when it is on. */
  gatewayPath?: string;
  /** Name of the Worker secret that holds the API key. */
  apiKeySecret?: string;
  /** Worker variable that must be "true" before the provider can be chosen (e.g. once its servers are deployed). */
  enabledVar?: string;
  /** Short name in front of each model in the portal's list. */
  shortLabel?: string;
  /**
   * The provider may use prompts and answers to improve its models (free tiers usually may). Content of
   * private repositories is never sent to such a provider. Missing counts as true: unknown is unsafe.
   */
  trainsOnData?: boolean;
  /** The provider bills per token. Models without a price then count with DEFAULT_PAID_PRICE, so the daily budget still holds. */
  paid?: boolean;
  /** Where a key is created; the portal links to it. */
  keyUrl?: string;
  /** The provider lists its models at GET {baseUrl}/models; the portal can load them once a key is set. */
  discoverModels?: boolean;
  /** Every model of this provider wants nine-character tool-call ids (Mistral). */
  shortToolCallIds?: boolean;
  /** Accepts `reasoning_effort` (low, medium, high) in the OpenAI format. */
  reasoningEffort?: boolean;
  /** One line for the portal: what the provider is good for. */
  description?: string;
  /** Price for a model of this provider without its own price; without it a paid provider counts DEFAULT_PAID_PRICE. */
  unknownModelPrice?: ModelPrice;
  /** Which models cost nothing; a key marked as free tier in the portal makes it "all" for that tenant. */
  free?: FreeRule;
  /** How thinking effort is sent: OpenAI's `reasoning_effort` (see reasoningEffort) or OpenRouter's `reasoning.effort`. */
  reasoningStyle?: "openai" | "openrouter";
  /** The provider names the cost of each call in its answer (`usage.cost` in USD); the ledger books that, not a list price. */
  reportsCost?: boolean;
  /** False: never chosen by automatic routing, only when picked by name (own GPUs with cold starts). */
  autoRoute?: boolean;
  /**
   * Rate limits count per model, not per account (Gemini: requests per day per project and model). A 429 of one model
   * then says nothing about the next, and does not take the provider out of the step.
   */
  limitsPerModel?: boolean;
  /**
   * Thinking models want each tool call's thought signature back on the next turn (Gemini 3:
   * `extra_content.google.thought_signature`); without one they refuse the request with 400.
   */
  thoughtSignatures?: boolean;
  /**
   * The provider knows only tool_choice "auto" (Z.ai). A step that must answer without a tool then goes out without the
   * tools instead of with "none", which it would refuse.
   */
  autoToolChoiceOnly?: boolean;
}

/** Assumed price of a paid model without a known price: deliberately high, so an unknown model cannot run up a bill. */
export const DEFAULT_PAID_PRICE: ModelPrice = { inputUsdPerM: 5, outputUsdPerM: 25 };

/**
 * DeepSeek's list prices of 01.12.2026 (api-docs.deepseek.com/quick_start/pricing): peak prices, half of them outside of
 * the peak hours, and cached input at a thirtieth to a fiftieth of the input price.
 */
const DEEPSEEK_OFF_PEAK: OffPeak = { factor: 0.5, peakUtc: [[1, 4], [6, 10]] };
const DEEPSEEK_FLASH: ModelPrice = { inputUsdPerM: 0.3, outputUsdPerM: 1.2, cacheReadUsdPerM: 0.006, offPeak: DEEPSEEK_OFF_PEAK };
const DEEPSEEK_PRO: ModelPrice = { inputUsdPerM: 1.32, outputUsdPerM: 3.96, cacheReadUsdPerM: 0.044, offPeak: DEEPSEEK_OFF_PEAK };

export interface ModelConfig {
  providers: Record<string, ProviderConfig>;
  aliases: Record<string, AliasTarget[]>;
}

/** The alias of a conversation's first, plain-text answer (flow-plan.md, K2). */
export const TALK_ALIAS = "talk";

export const DEFAULT_MODEL_CONFIG: ModelConfig = {
  providers: {
    // Paid providers. Each is used once a key is set, in the portal (per tenant, encrypted) or as a Worker
    // secret of the owner. trainsOnData is false only where the provider's API terms exclude training by default.
    anthropic: {
      kind: "anthropic",
      label: "Anthropic (Claude)",
      shortLabel: "Claude",
      description: "Stärkste Wahl für Agenten mit Werkzeugen und Code; API-Daten werden nicht zum Training genutzt.",
      trainsOnData: false,
      paid: true,
      discoverModels: true,
      keyUrl: "https://console.anthropic.com/settings/keys",
      baseUrl: "https://api.anthropic.com",
      apiKeySecret: "ANTHROPIC_API_KEY",
      models: [
        // Prices of 01.12.2026 (platform.claude.com/docs/en/about-claude/pricing); cache writes at the five-minute rate.
        { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", note: "Standard für Agenten", inputUsdPerM: 2, outputUsdPerM: 10, cacheReadUsdPerM: 0.1, cacheWriteUsdPerM: 2.5 },
        { id: "claude-opus-5-5", label: "Claude Opus 5.5", note: "für schwierige Aufgaben", inputUsdPerM: 4, outputUsdPerM: 20, cacheReadUsdPerM: 0.2, cacheWriteUsdPerM: 5 },
        { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", note: "schnell und günstig", inputUsdPerM: 0.1, outputUsdPerM: 0.5, cacheReadUsdPerM: 0.01, cacheWriteUsdPerM: 0.125, longContext: { aboveTokens: 100_000, factor: 5 } },
      ],
    },
    openai: {
      kind: "openai-compatible",
      label: "OpenAI",
      shortLabel: "OpenAI",
      description: "GPT-Modelle; API-Daten werden standardmäßig nicht zum Training genutzt. Modelle werden nach dem Schlüssel geladen.",
      trainsOnData: false,
      paid: true,
      discoverModels: true,
      keyUrl: "https://platform.openai.com/api-keys",
      baseUrl: "https://api.openai.com/v1",
      gatewayPath: "openai",
      apiKeySecret: "OPENAI_API_KEY",
      reasoningEffort: true,
      models: [],
    },
    deepseek: {
      kind: "openai-compatible",
      label: "DeepSeek",
      shortLabel: "DeepSeek",
      description: "Sehr günstig. Laut Datenschutzerklärung dürfen Eingaben zum Training genutzt werden (Widerspruch möglich), Speicherung in China: nur für Projekte mit offener Datenrichtlinie.",
      trainsOnData: true,
      paid: true,
      discoverModels: true,
      keyUrl: "https://platform.deepseek.com/api_keys",
      baseUrl: "https://api.deepseek.com/v1",
      gatewayPath: "deepseek",
      apiKeySecret: "DEEPSEEK_API_KEY",
      unknownModelPrice: DEEPSEEK_PRO,
      models: [
        { id: "deepseek-flash", label: "DeepSeek Flash", note: "günstig, schnell", ...DEEPSEEK_FLASH },
        { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro", note: "stärker", ...DEEPSEEK_PRO },
        // Older names some keys still accept; priced like the model they point to.
        { id: "deepseek-chat", label: "DeepSeek Chat (alter Name)", ...DEEPSEEK_FLASH },
        { id: "deepseek-reasoner", label: "DeepSeek Reasoner (alter Name)", ...DEEPSEEK_PRO },
      ],
    },
    moonshot: {
      kind: "openai-compatible",
      label: "Moonshot (Kimi)",
      shortLabel: "Kimi",
      description: "Kimi-Modelle mit langem Kontext. Modelle werden nach dem Schlüssel geladen.",
      trainsOnData: true,
      paid: true,
      discoverModels: true,
      keyUrl: "https://platform.moonshot.ai/console/api-keys",
      baseUrl: "https://api.moonshot.ai/v1",
      apiKeySecret: "MOONSHOT_API_KEY",
      models: [],
    },
    mistral: {
      kind: "openai-compatible",
      label: "Mistral AI",
      shortLabel: "Mistral",
      description: "Europäischer Anbieter. Modelle werden nach dem Schlüssel geladen.",
      trainsOnData: true,
      paid: true,
      discoverModels: true,
      shortToolCallIds: true,
      keyUrl: "https://console.mistral.ai/api-keys",
      baseUrl: "https://api.mistral.ai/v1",
      gatewayPath: "mistral",
      apiKeySecret: "MISTRAL_API_KEY",
      models: [],
    },
    groq: {
      kind: "openai-compatible",
      label: "Groq",
      shortLabel: "Groq",
      description: "Sehr schnelle Antworten auf offenen Modellen. Modelle werden nach dem Schlüssel geladen.",
      trainsOnData: true,
      paid: true,
      discoverModels: true,
      keyUrl: "https://console.groq.com/keys",
      baseUrl: "https://api.groq.com/openai/v1",
      gatewayPath: "groq",
      apiKeySecret: "GROQ_API_KEY",
      models: [],
    },
    xai: {
      kind: "openai-compatible",
      label: "xAI (Grok)",
      shortLabel: "Grok",
      description: "Grok-Modelle. Modelle werden nach dem Schlüssel geladen.",
      trainsOnData: true,
      paid: true,
      discoverModels: true,
      keyUrl: "https://console.x.ai",
      baseUrl: "https://api.x.ai/v1",
      gatewayPath: "grok",
      apiKeySecret: "XAI_API_KEY",
      reasoningEffort: true,
      models: [],
    },
    together: {
      kind: "openai-compatible",
      label: "Together AI",
      shortLabel: "Together",
      description: "Viele offene Modelle (Llama, Qwen, DeepSeek, Kimi) über eine API.",
      trainsOnData: true,
      paid: true,
      discoverModels: true,
      keyUrl: "https://api.together.ai/settings/api-keys",
      baseUrl: "https://api.together.xyz/v1",
      apiKeySecret: "TOGETHER_API_KEY",
      models: [],
    },
    fireworks: {
      kind: "openai-compatible",
      label: "Fireworks AI",
      shortLabel: "Fireworks",
      description: "Schnelle offene Modelle. Modelle werden nach dem Schlüssel geladen.",
      trainsOnData: true,
      paid: true,
      discoverModels: true,
      keyUrl: "https://fireworks.ai/account/api-keys",
      baseUrl: "https://api.fireworks.ai/inference/v1",
      apiKeySecret: "FIREWORKS_API_KEY",
      models: [],
    },
    gemini: {
      kind: "openai-compatible",
      label: "Google Gemini",
      shortLabel: "Gemini",
      // Free tier of the Gemini API: Google may use requests for product improvement.
      trainsOnData: true,
      description: "Kostenlose Stufe von Google AI Studio; Eingaben dürfen ausgewertet werden.",
      discoverModels: true,
      keyUrl: "https://aistudio.google.com/apikey",
      models: [
        { id: "gemini-flash-latest", label: "Gemini Flash (aktuell)", inputUsdPerM: 0, outputUsdPerM: 0 },
        { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", inputUsdPerM: 0, outputUsdPerM: 0 },
      ],
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      gatewayPath: "google-ai-studio/v1beta/openai",
      apiKeySecret: "GEMINI_API_KEY",
      // 07.12.2026: a 429 of a model without free quota took all of Gemini out of the step, and a missing thought
      // signature failed every step after the first tool call (400); see models/openai-compatible.ts.
      limitsPerModel: true,
      thoughtSignatures: true,
      reasoningEffort: true,
      free: "all",
    },
    // NVIDIA's API catalog (build.nvidia.com): free for members of the developer program, about 40 requests a minute
    // per key. OpenAI format at a fixed address, so only the key (nvapi-…) is entered. NVIDIA's terms say nothing
    // binding about training on trial data: treated as evaluating, so private projects never reach it.
    nvidia: {
      kind: "openai-compatible",
      label: "NVIDIA (build.nvidia.com)",
      shortLabel: "NVIDIA",
      description: "Kostenloser Zugang zu vielen offenen Modellen (Llama, DeepSeek, Qwen, Kimi, Nemotron, gpt-oss), etwa 40 Anfragen pro Minute. Nur den Schlüssel (nvapi-…) eintragen; die Modelle lädt die Plattform selbst.",
      trainsOnData: true,
      free: "all",
      discoverModels: true,
      keyUrl: "https://build.nvidia.com/settings/api-keys",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      apiKeySecret: "NVIDIA_API_KEY",
      models: [
        { id: "moonshotai/kimi-k2-instruct", label: "Kimi K2", note: "stark mit Werkzeugen" },
        { id: "openai/gpt-oss-120b", label: "gpt-oss 120B", note: "denkt nach" },
        { id: "meta/llama-3.3-70b-instruct", label: "Llama 3.3 70B", note: "schnell, solide" },
      ],
    },
    cerebras: {
      kind: "openai-compatible",
      label: "Cerebras",
      shortLabel: "Cerebras",
      description: "Sehr schnelle Antworten auf offenen Modellen; es gibt eine kostenlose Stufe mit Tageskontingent (dann beim Schlüssel „kostenlose Stufe“ ankreuzen).",
      trainsOnData: true,
      paid: true,
      discoverModels: true,
      keyUrl: "https://cloud.cerebras.ai/platform",
      baseUrl: "https://api.cerebras.ai/v1",
      apiKeySecret: "CEREBRAS_API_KEY",
      models: [],
    },
    // Z.ai (Zhipu), the GLM models, list prices of 08.12.2026 (docs.z.ai/guides/overview/pricing). Three flash models
    // cost nothing; the rest is billed. The API has no GET /models, so the catalog stands here. Its terms exclude
    // training on API content except for abuse and safety: counted as evaluating, as for the other Chinese providers.
    // Not the Coding Plan: that one may only be used from Z.ai's supported tools and runs as a coder on a machine
    // (nodes/port.ts, "zai").
    zai: {
      kind: "openai-compatible",
      label: "Z.ai (GLM)",
      shortLabel: "GLM",
      description: "GLM-Modelle von Z.ai; GLM-4.7-Flash, GLM-4.5-Flash und GLM-4.6V-Flash sind kostenlos. Ein Schlüssel der normalen API (nicht des Coding Plans) genügt.",
      trainsOnData: true,
      paid: true,
      keyUrl: "https://z.ai/manage-apikey/apikey-list",
      baseUrl: "https://api.z.ai/api/paas/v4",
      apiKeySecret: "ZAI_API_KEY",
      free: { ids: ["glm-4.7-flash", "glm-4.5-flash", "glm-4.6v-flash"] },
      // tool_choice takes only "auto" (docs.z.ai, chat completion); the free flash models allow few requests at a time
      // each, so a 429 of one says nothing about the next.
      autoToolChoiceOnly: true,
      limitsPerModel: true,
      unknownModelPrice: { inputUsdPerM: 1.4, outputUsdPerM: 4.4, cacheReadUsdPerM: 0.26 },
      models: [
        { id: "glm-4.7-flash", label: "GLM-4.7-Flash", note: "kostenlos", inputUsdPerM: 0, outputUsdPerM: 0, quality: 0.72 },
        { id: "glm-4.5-flash", label: "GLM-4.5-Flash", note: "kostenlos", inputUsdPerM: 0, outputUsdPerM: 0, quality: 0.62 },
        { id: "glm-4.6v-flash", label: "GLM-4.6V-Flash", note: "kostenlos, liest Bilder", inputUsdPerM: 0, outputUsdPerM: 0, quality: 0.55 },
        { id: "glm-5.4", label: "GLM-5.4", note: "stärkstes, 1 Mio. Kontext", inputUsdPerM: 1.4, outputUsdPerM: 4.4, cacheReadUsdPerM: 0.26, context: 1_000_000, quality: 0.88 },
        { id: "glm-5.3", label: "GLM-5.3", inputUsdPerM: 1.4, outputUsdPerM: 4.4, cacheReadUsdPerM: 0.26, context: 1_000_000, quality: 0.86 },
        { id: "glm-5.3-flash", label: "GLM-5.3-Flash", note: "günstig, schnell", inputUsdPerM: 0.15, outputUsdPerM: 0.5, cacheReadUsdPerM: 0.03, context: 1_000_000, quality: 0.78 },
        { id: "glm-5", label: "GLM-5", inputUsdPerM: 1, outputUsdPerM: 3.2, cacheReadUsdPerM: 0.2, context: 200_000 },
        { id: "glm-4.7", label: "GLM-4.7", inputUsdPerM: 0.6, outputUsdPerM: 2.2, cacheReadUsdPerM: 0.11, context: 200_000 },
        { id: "glm-4.5-air", label: "GLM-4.5-Air", note: "günstig", inputUsdPerM: 0.2, outputUsdPerM: 1.1, cacheReadUsdPerM: 0.03, quality: 0.72 },
      ],
    },
    openrouter: {
      kind: "openai-compatible",
      label: "OpenRouter",
      shortLabel: "OpenRouter",
      description: "Ein Schlüssel für Hunderte Modelle vieler Anbieter; Datenschutz hängt vom jeweiligen Modell ab.",
      trainsOnData: true,
      paid: true,
      discoverModels: true,
      keyUrl: "https://openrouter.ai/settings/keys",
      models: [],
      baseUrl: "https://openrouter.ai/api/v1",
      gatewayPath: "openrouter",
      apiKeySecret: "OPENROUTER_API_KEY",
      // Models ending in ":free" cost nothing (rate-limited per day); everything else is billed.
      free: { suffix: ":free" },
      reasoningEffort: true,
      reasoningStyle: "openrouter",
      // Every answer carries usage.cost in credits, one credit is one US dollar (openrouter.ai/docs/use-cases/usage-accounting).
      reportsCost: true,
    },
    // Own GPUs on Modal (apps/api/modal/llm.py), billed per second and idle at zero. Never part of
    // an alias chain: only used when a thread picks one of these models explicitly.
    modal: {
      kind: "openai-compatible",
      label: "Modal (eigene GPUs)",
      shortLabel: "Modal",
      // Our own vLLM servers: nothing leaves the workspace.
      trainsOnData: false,
      description: "Eigene Open-Weight-Modelle auf gemieteten GPUs; skaliert auf null, daher Kaltstart nach einer Pause.",
      apiKeySecret: "MODAL_LLM_API_KEY",
      enabledVar: "MODAL_ENABLED",
      autoRoute: false,
      models: [
        {
          id: "mistralai/Ministral-3-8B-Instruct-2512",
          label: "Ministral 3 8B",
          shortToolCallIds: true,
          baseUrl: "https://ugur44ist--uguroezdamar-llm-ministral.us-east.modal.run/v1",
          note: "L40S, ca. 1,95 $/h, Kaltstart 1–2 min",
          inputUsdPerM: 0,
          outputUsdPerM: 0,
        },
        {
          id: "google/gemma-4-26B-A4B-it",
          label: "Gemma 4 26B-A4B",
          baseUrl: "https://ugur44ist--uguroezdamar-llm-gemma.us-east.modal.run/v1",
          note: "H100, ca. 3,95 $/h, Kaltstart 1–3 min",
          inputUsdPerM: 0,
          outputUsdPerM: 0,
        },
      ],
    },
    "workers-ai": {
      kind: "workers-ai",
      label: "Cloudflare Workers AI",
      shortLabel: "Workers AI",
      // Cloudflare does not train on Workers AI customer content.
      trainsOnData: false,
      description: "Läuft direkt bei Cloudflare, kein Schlüssel nötig; kleines kostenloses Tageskontingent.",
      free: "all",
      models: [
        { id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", label: "Llama 3.3 70B", inputUsdPerM: 0, outputUsdPerM: 0 },
        { id: "@cf/meta/llama-3.1-8b-instruct-fast", label: "Llama 3.1 8B (schnell)", inputUsdPerM: 0, outputUsdPerM: 0, quality: 0.4 },
      ],
    },
  },
  // A provider without a key is skipped, so a paid provider at the front costs nothing until a key exists.
  // Free tier as of 2026-11 (aistudio.google.com/docs/pricing). gemini-flash-latest is Google's
  // rolling alias; gemini-2.5-flash is deprecated and must not be used.
  aliases: {
    // Planning runs rarely and decides everything after it (ADR 0058, B3): the strongest model first.
    "planner-strong": [
      { provider: "anthropic", model: "claude-opus-5-5" },
      { provider: "anthropic", model: "claude-sonnet-5-5" },
      { provider: "gemini", model: "gemini-flash-latest" },
      { provider: "workers-ai", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" },
    ],
    "chef-smart": [
      { provider: "anthropic", model: "claude-sonnet-5-5" },
      { provider: "gemini", model: "gemini-flash-latest" },
      { provider: "gemini", model: "gemini-3.5-flash-lite" },
      { provider: "workers-ai", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" },
    ],
    coder: [
      { provider: "anthropic", model: "claude-sonnet-5-5" },
      { provider: "gemini", model: "gemini-flash-latest" },
      { provider: "gemini", model: "gemini-3.5-flash-lite" },
      { provider: "workers-ai", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" },
    ],
    // Talking is cheap, working is strong (flow-plan.md, K2): the first step of a conversation, as long as it answers
    // with text and not with a tool. DeepSeek only where the data policy allows it; private content goes to Haiku.
    [TALK_ALIAS]: [
      { provider: "deepseek", model: "deepseek-flash" },
      { provider: "anthropic", model: "claude-haiku-5-5" },
      { provider: "gemini", model: "gemini-3.5-flash-lite" },
      { provider: "workers-ai", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" },
    ],
    "worker-cheap": [
      { provider: "anthropic", model: "claude-haiku-5-5" },
      { provider: "gemini", model: "gemini-3.5-flash-lite" },
      { provider: "workers-ai", model: "@cf/meta/llama-3.1-8b-instruct-fast" },
    ],
  },
};
