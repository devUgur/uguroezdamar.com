import type { CatalogModel, ProviderConfig } from "./config.ts";

/**
 * What a model can be expected to do before the platform has seen it work: an estimate from its name. Pure functions,
 * no network: a model a key unlocks tomorrow gets a sensible place at once, and the learned health (models/health.ts)
 * corrects the estimate as calls come in. A catalog entry's own `quality` always wins over the estimate.
 */
export interface ModelProfile {
  /** 0–1: how good the answers are likely to be, for agents with tools. */
  quality: number;
  /** 0–1: how fast it is likely to answer (small models and fast hardware score high). */
  speed: number;
  /** A model that thinks before it answers. */
  reasoning: boolean;
  /** Trained for code. */
  coding: boolean;
  /** Where the platform knows the context window. */
  context: number | null;
  /** False only when the catalog says so; otherwise learned from refusals. */
  tools: boolean;
}

/** Families whose rough standing is known; first match wins, so the specific patterns come first. */
const FAMILIES: [RegExp, number][] = [
  [/claude-opus|claude-fable/, 0.97],
  [/claude-sonnet/, 0.93],
  [/claude-haiku/, 0.78],
  [/gpt-5(?!.*(mini|nano))|(^|\/)o3(?!-mini)|(^|\/)o4(?!-mini)/, 0.92],
  [/gpt-5.*mini|o4-mini|o3-mini/, 0.82],
  [/gpt-5.*nano/, 0.66],
  [/gpt-oss-120b/, 0.8],
  [/gpt-oss-20b/, 0.62],
  [/gpt-4\.1(?!.*(mini|nano))|gpt-4o(?!-mini)/, 0.78],
  [/gemini.*pro/, 0.9],
  [/gemini.*flash-lite/, 0.68],
  [/gemini.*flash/, 0.8],
  [/grok-4|grok-5/, 0.9],
  [/grok.*mini/, 0.7],
  [/grok-3/, 0.82],
  [/deepseek.*(r1|r2|v3|v4|reasoner|pro)/, 0.85],
  [/deepseek/, 0.78],
  [/kimi-k2|kimi-k3/, 0.85],
  [/kimi|moonshot/, 0.75],
  [/qwen3.*(235b|480b|max|coder-plus)/, 0.84],
  [/qwen3.*coder/, 0.78],
  [/qwen3/, 0.7],
  [/qwq|qwen2\.5.*(72b|coder-32b)/, 0.68],
  [/glm-5|glm-4\.[5-9]/, 0.83],
  [/minimax-m[12]/, 0.8],
  [/nemotron.*ultra/, 0.8],
  [/nemotron.*super/, 0.74],
  [/nemotron.*nano/, 0.5],
  [/llama-4.*maverick/, 0.74],
  [/llama-4/, 0.68],
  [/llama.*405b/, 0.72],
  [/llama.*(70b|90b)/, 0.68],
  [/llama.*(1b|3b|8b|11b)/, 0.42],
  [/mistral-large|magistral-medium/, 0.8],
  [/devstral|codestral|mistral-medium/, 0.74],
  [/magistral-small|mistral-small/, 0.6],
  [/ministral/, 0.5],
  [/gemma-4/, 0.64],
  [/gemma/, 0.55],
  [/phi-4/, 0.55],
];

const REASONING = /(^|[-/_])(r1|r2|reasoner|thinking|think|qwq)([-/_:.]|$)|(^|\/)o[34](-|$)|gpt-oss|gpt-5|magistral|nemotron.*(ultra|super)|deepseek-v4-pro|gemini.*pro|claude-(opus|sonnet|fable)/;
const CODING = /coder|codestral|devstral|code|claude|gpt-5|kimi-k2|glm-/;
const FAST_NAME = /flash|lite|mini|nano|instant|turbo|fast|small|haiku/;
/** Hardware built for speed: the same model answers there several times faster. */
const FAST_PROVIDERS = new Set(["groq", "cerebras", "workers-ai"]);

/** Total parameters in billions from the name (`qwen3-235b-a22b` → 235); 0 when the name does not say. */
export function parameterCount(modelId: string): number {
  const sizes = [...modelId.toLowerCase().matchAll(/(?:^|[-_/:.])(\d+(?:\.\d+)?)b(?=$|[-_/:.])/g)].map((match) => Number(match[1]));
  return sizes.length ? Math.max(...sizes) : 0;
}

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));

/** Estimated quality from family or size; unknown and small models stay low, so they only fill in at the end. */
export function qualityOf(modelId: string): number {
  const id = modelId.toLowerCase();
  for (const [pattern, quality] of FAMILIES) if (pattern.test(id)) return quality;
  const size = parameterCount(id);
  // Doubling the size is worth roughly a tenth; 7B is the floor of a usable agent.
  return size ? clamp(0.4 + 0.1 * Math.log2(size / 7), 0.25, 0.78) : 0.45;
}

export function profileOf(providerId: string, provider: ProviderConfig | undefined, model: CatalogModel | undefined, modelId: string): ModelProfile {
  const id = modelId.toLowerCase();
  const quality = clamp(model?.quality ?? qualityOf(id));
  const size = parameterCount(id);
  // Larger and better models answer slower; a name like flash or mini and fast hardware make up for it.
  const base = size ? clamp(1 - Math.log2(Math.max(size, 1)) / 10) : clamp(1.05 - quality);
  const speed = clamp(base + (FAST_NAME.test(id) ? 0.2 : 0) + (FAST_PROVIDERS.has(providerId) || provider?.kind === "workers-ai" ? 0.25 : 0));
  return {
    quality,
    speed,
    reasoning: REASONING.test(id),
    coding: CODING.test(id),
    context: model?.context ?? null,
    tools: model?.tools !== false,
  };
}

/** True when the model costs nothing under the provider's rule (or the tenant's key is on a free tier). */
export function isFreeModel(provider: ProviderConfig | undefined, modelId: string): boolean {
  const rule = provider?.free;
  if (!rule) return false;
  if (rule === "all") return true;
  return "ids" in rule ? rule.ids.includes(modelId) : modelId.endsWith(rule.suffix);
}

/** Rough token count of a prompt: four characters per token is close enough to keep a model under its window. */
export function estimateTokens(texts: (string | null | undefined)[]): number {
  return Math.ceil(texts.reduce((sum, text) => sum + (text?.length ?? 0), 0) / 4);
}
