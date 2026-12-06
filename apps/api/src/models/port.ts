/**
 * ModelPort: the only way agents reach a language model. Providers are adapters behind it;
 * which provider and model serve an alias is configuration (models/config.ts), not code.
 */
export type Role = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: string;
  /** JSON-encoded arguments, as the model produced them. */
  arguments: string;
}

export interface ChatMessage {
  role: Role;
  content: string | null;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  /**
   * The answer exactly as one provider returned it (Anthropic: all content blocks, thinking included).
   * The same provider gets it back unchanged on the next turn; every other provider uses content and toolCalls.
   */
  raw?: { provider: string; content: unknown };
}

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema of the arguments object. */
  parameters: Record<string, unknown>;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  tools?: ToolSpec[];
  /**
   * "none": the model must answer in text although tools are listed (the last round of a run). The tools stay in the
   * request because earlier turns used them; a provider that cannot forbid them gets none.
   */
  toolChoice?: "auto" | "none";
  temperature?: number;
  maxTokens?: number;
  /** How hard the model should think, where the provider supports it; otherwise ignored. */
  effort?: "low" | "medium" | "high";
  /** Give up when the provider has not started to answer within this many milliseconds. */
  timeoutMs?: number;
}

export interface Usage {
  /** All input tokens, cached ones included. */
  inputTokens: number;
  outputTokens: number;
  /** Part of the input served from the provider's prompt cache, where it reports it. */
  cacheReadTokens?: number;
  /** Input written to the prompt cache (Anthropic). */
  cacheWriteTokens?: number;
}

export interface ChatResult {
  message: ChatMessage;
  usage: Usage;
}

export interface ModelPort {
  readonly provider: string;
  /** False when the provider's credentials are missing; the router then skips it. */
  available(): boolean;
  /** External providers count against the per-invocation subrequest budget; Cloudflare bindings do not. */
  readonly external: boolean;
  /** With onDelta the adapter streams and reports the answer text as it arrives, if it can. */
  chat(request: ChatRequest, onDelta?: (text: string) => void): Promise<ChatResult>;
}

/**
 * The router found no model it may try: none has a key, or every one that has is below the quality a step of work
 * needs (strategy.ts, floor). Retrying the same step changes nothing until a key or a model is added, so the workflow
 * engine hands such a step to Ugur at once and says why.
 */
export const NO_CAPABLE_MODEL = "Kein geeignetes Modell erreichbar";

export class ModelError extends Error {
  constructor(
    message: string,
    readonly provider: string,
    readonly status?: number,
    /** How long the provider asked to wait (Retry-After), where it said so. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }

  /** Rate limits, outages and timeouts are worth a fallback; a malformed request is not. */
  get retryable(): boolean {
    // 404: this provider does not know the model (renamed or retired); the next target may.
    return this.status === undefined || this.status === 404 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

/**
 * The provider closed the stream without any text or tool call. Nothing reached the live view yet, so asking the
 * same model once more is safe; it is usually a hiccup of the provider, not of the request.
 */
export class EmptyResponseError extends ModelError {
  constructor(
    message: string,
    provider: string,
    /** The answer hit max_tokens before any text: a thinking model spent the whole limit on reasoning. */
    readonly lengthLimited = false,
    /** What the empty answer used; the provider bills it. */
    readonly usage?: Usage,
  ) {
    super(message, provider);
  }
}
