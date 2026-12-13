import Anthropic from "@anthropic-ai/sdk";

/** Model ids that are certainly not chat models (NVIDIA's catalog also lists guards, retrievers, extractors, code-completion and vision models); the picker would only fill up with them. */
const NOT_CHAT = /(embed|embedding|whisper|tts|transcribe|audio|realtime|dall-e|image|moderation|rerank|vision-preview|search-preview|sora|veo|imagen|lyria|aqa|guard|safety|reward|retriever|nemoretriever|-parse|paligemma|deplot|kosmos|fuyu|neva|vila|ocr|stable-diffusion|sdxl|flux|gliner|starcoder|calibration|-pii(?:$|[-:])|:batch$|(?:^|[-/])live(?:[-.]|$))/i;
const MAX_MODELS = 400;

/** False for ids that are certainly no chat model (embeddings, guards, image models, OpenRouter's batch variants). */
export function isChatModel(id: string): boolean {
  return !NOT_CHAT.test(id);
}

/** What a provider's list says about one model. Only what it states; a missing field stays unknown. */
export interface ModelFacts {
  /** Context window in tokens. */
  context?: number;
  /** False: the list names the parameters the model takes and tools are not among them. */
  tools?: boolean;
  inputUsdPerM?: number;
  outputUsdPerM?: number;
}

/** One entry of a model list as OpenRouter writes it; other providers leave these fields out. */
interface ListedModel {
  id?: string;
  name?: string;
  context_length?: unknown;
  supported_parameters?: unknown;
  pricing?: { prompt?: unknown; completion?: unknown };
}

/** Prices come as dollars per token, in text ("0.0000003"); negative or unreadable ones are no price. */
function perMillion(value: unknown): number | undefined {
  const amount = typeof value === "string" || typeof value === "number" ? Number(value) : Number.NaN;
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 1_000_000 * 10_000) / 10_000 : undefined;
}

export function factsOf(entry: ListedModel): ModelFacts | null {
  const facts: ModelFacts = {};
  if (typeof entry.context_length === "number" && entry.context_length > 0) facts.context = Math.round(entry.context_length);
  if (Array.isArray(entry.supported_parameters)) facts.tools = entry.supported_parameters.includes("tools");
  const input = perMillion(entry.pricing?.prompt);
  const output = perMillion(entry.pricing?.completion);
  if (input !== undefined && output !== undefined) Object.assign(facts, { inputUsdPerM: input, outputUsdPerM: output });
  return Object.keys(facts).length ? facts : null;
}

export interface DiscoveryTarget {
  kind: "openai-compatible" | "anthropic";
  baseUrl: string;
  apiKey: string;
}

/**
 * Asks a provider which models this key may use. Doubles as the key test: a wrong key fails here, before an agent
 * runs into it. OpenAI-compatible providers answer GET {baseUrl}/models; Anthropic is asked through its SDK.
 */
export async function discoverModels(target: DiscoveryTarget): Promise<string[]> {
  return (await discoverCatalog(target)).models;
}

/** The same list with what the provider says about each model (ModelFacts), by id. */
export async function discoverCatalog(target: DiscoveryTarget): Promise<{ models: string[]; facts: Record<string, ModelFacts> }> {
  const ids: string[] = [];
  const said = new Map<string, ModelFacts>();
  if (target.kind === "anthropic") {
    const client = new Anthropic({ apiKey: target.apiKey, maxRetries: 0, timeout: 20_000 });
    for await (const model of client.models.list({ limit: 100 })) {
      ids.push(model.id);
      if (ids.length >= MAX_MODELS) break;
    }
  } else {
    const response = await fetch(`${target.baseUrl.replace(/\/+$/, "")}/models`, {
      headers: { authorization: `Bearer ${target.apiKey}`, accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`${response.status}: ${(await response.text()).slice(0, 300)}`);
    const body = (await response.json()) as { data?: ListedModel[]; models?: ListedModel[] };
    for (const entry of body.data ?? body.models ?? []) {
      // Gemini lists "models/gemini-…"; the chat endpoint wants the bare id.
      const id = (entry.id ?? entry.name)?.replace(/^models\//, "");
      if (!id) continue;
      ids.push(id);
      const facts = factsOf(entry);
      if (facts) said.set(id, facts);
    }
  }
  const models = [...new Set(ids)].filter((id) => !NOT_CHAT.test(id)).sort().slice(0, MAX_MODELS);
  return { models, facts: Object.fromEntries(models.flatMap((id) => (said.has(id) ? [[id, said.get(id)!]] : []))) };
}
