import type { ChatMessage, ChatRequest, ChatResult, ModelPort, ToolCall, Usage } from "./port.ts";
import { EmptyResponseError, ModelError } from "./port.ts";
import { wireArguments } from "./tool-arguments.ts";

interface WireToolCall {
  index?: number;
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string | Record<string, unknown> };
  /** Provider fields beside the call (Gemini: `{ google: { thought_signature } }`); they go back unchanged. */
  extra_content?: Record<string, unknown>;
}

interface WireMessage {
  role?: string;
  content?: string | null;
  tool_calls?: WireToolCall[];
  /** DeepSeek's thinking; in thinking mode it has to come back with the tool calls it led to. */
  reasoning_content?: string | null;
}

/**
 * What a provider wants back on the next turn beyond text and tool calls, kept in ChatMessage.raw under the provider's
 * name: DeepSeek's reasoning, and each tool call's extra fields (Gemini's thought signature) by the call's id.
 */
interface ReturnedContent {
  reasoning?: string;
  extras?: Record<string, Record<string, unknown>>;
}

/**
 * Gemini's documented stand-in for a missing thought signature: for tool calls another model made, or that were
 * stored before signatures were kept. Without any signature Gemini 3 refuses the whole request.
 */
export const SKIP_SIGNATURE = "skip_thought_signature_validator";

/** Reasoning kept for the next turn; beyond it the thinking is cut (DeepSeek only checks that it is there). */
const KEPT_REASONING = 60_000;

interface WireUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  /** OpenAI and most compatible providers. */
  prompt_tokens_details?: { cached_tokens?: number };
  /** DeepSeek. */
  prompt_cache_hit_tokens?: number;
  /** OpenRouter: what this call cost, in credits (US dollars). */
  cost?: number;
}

interface WireResponse {
  choices?: { message?: WireMessage }[];
  usage?: WireUsage;
}

interface WireChunk {
  choices?: { delta?: WireMessage; finish_reason?: string | null }[];
  usage?: WireUsage;
}

/**
 * Adapter for every provider that speaks the OpenAI chat-completions format: Gemini (Google AI
 * Studio), OpenRouter, DeepSeek, OpenAI, and the Cloudflare AI Gateway in front of any of them.
 */
export class OpenAICompatibleModel implements ModelPort {
  readonly external = true;

  constructor(
    readonly provider: string,
    private readonly baseUrl: string,
    private readonly apiKey: string | undefined,
    private readonly extraHeaders: Record<string, string> = {},
    private readonly options: { shortToolCallIds?: boolean; reasoningEffort?: boolean; reasoningStyle?: "openai" | "openrouter"; thoughtSignatures?: boolean; autoToolChoiceOnly?: boolean; reportsCost?: boolean } = {},
  ) {}

  available(): boolean {
    return Boolean(this.apiKey);
  }

  /** Thinking effort in the provider's own field; nothing where it has none. */
  private effort(effort: ChatRequest["effort"]): Record<string, unknown> {
    if (!effort || !this.options.reasoningEffort) return {};
    return this.options.reasoningStyle === "openrouter" ? { reasoning: { effort } } : { reasoning_effort: effort };
  }

  async chat(request: ChatRequest, onDelta?: (text: string) => void): Promise<ChatResult> {
    if (onDelta) {
      try {
        return await this.send(request, onDelta);
      } catch (error) {
        // A provider that rejects streaming gets one plain retry; other errors go to the router.
        if (!(error instanceof ModelError) || error.status !== 400) throw error;
      }
    }
    return this.send(request);
  }

  private async send(request: ChatRequest, onDelta?: (text: string) => void): Promise<ChatResult> {
    // A provider that knows only "auto" gets no tools for a step that must answer in words.
    const offered = request.toolChoice === "none" && this.options.autoToolChoiceOnly ? undefined : request.tools;
    const body = {
      model: request.model,
      messages: request.messages.map((message) => toWire(message, this.options.shortToolCallIds ? shortId : undefined, this.provider, this.options.thoughtSignatures)),
      tools: offered?.length ? offered.map((tool) => ({ type: "function", function: tool })) : undefined,
      tool_choice: request.toolChoice === "none" && offered?.length ? "none" : undefined,
      temperature: request.temperature,
      max_tokens: request.maxTokens,
      ...this.effort(request.effort),
      stream: onDelta ? true : undefined,
      // Without it most providers send no token counts in a stream, and the ledger would record zero.
      stream_options: onDelta ? { include_usage: true } : undefined,
    };

    // The timeout covers the wait for the provider to start answering; a stream that has begun runs to its end.
    const controller = new AbortController();
    const timer = request.timeoutMs ? setTimeout(() => controller.abort(), request.timeoutMs) : undefined;
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.apiKey ?? ""}`,
          ...this.extraHeaders,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) throw new ModelError(`${this.provider}: timeout, no answer within ${request.timeoutMs} ms`, this.provider, 408);
      throw new ModelError(`${this.provider}: ${error instanceof Error ? error.message : String(error)}`, this.provider);
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      // Long enough for the details after the message (Gemini names the quota and its limit there).
      throw new ModelError(`${this.provider} ${response.status}: ${(await response.text()).slice(0, 1_500)}`, this.provider, response.status, retryAfter(response.headers.get("retry-after")));
    }
    if (onDelta && response.body && (response.headers.get("content-type") ?? "").includes("text/event-stream")) {
      return readStream(response.body, onDelta, this.provider, this.options.reportsCost);
    }

    const data = JSON.parse(await response.text()) as WireResponse;
    const message = data.choices?.[0]?.message;
    if (!message) throw new ModelError(`${this.provider}: response without a message`, this.provider);
    return { message: fromWire(message, this.provider), usage: usageOf(data.usage, this.options.reportsCost) };
  }
}

/** Retry-After in seconds or as a date, in milliseconds from now. */
export function retryAfter(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(0, at - now) : undefined;
}

/** `reportsCost`: only a provider known to send its bill is believed; another one's `cost` field could mean anything. */
export function usageOf(usage: WireUsage | undefined, reportsCost = false): Usage {
  const cost = reportsCost ? usage?.cost : undefined;
  return {
    inputTokens: usage?.prompt_tokens ?? 0,
    outputTokens: usage?.completion_tokens ?? 0,
    cacheReadTokens: usage?.prompt_tokens_details?.cached_tokens ?? usage?.prompt_cache_hit_tokens ?? 0,
    ...(typeof cost === "number" && Number.isFinite(cost) && cost >= 0 ? { reportedCostUsd: cost } : {}),
  };
}

/** Reads a server-sent-events stream and assembles text and tool calls from the deltas. */
async function readStream(body: ReadableStream<Uint8Array>, onDelta: (text: string) => void, provider: string, reportsCost = false): Promise<ChatResult> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let content = "";
  let usage: Usage = { inputTokens: 0, outputTokens: 0 };
  let finish: string | null = null;
  let reasoning = "";
  type Assembled = { id?: string; name: string; arguments: string; extra?: Record<string, unknown> };
  // In the order they began. A provider's index says which call a piece belongs to; Gemini gives parallel calls the
  // same index (or none) but each its own id, so a new id begins a new call (07.12.2026: two calls became one,
  // "repo_search_codecode_verify" with `{…}{…}`, and every later request of the conversation was refused).
  const calls: Assembled[] = [];
  const open = new Map<number, Assembled>();

  const handle = (line: string) => {
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let chunk: WireChunk;
    try {
      chunk = JSON.parse(payload) as WireChunk;
    } catch {
      return;
    }
    if (chunk.usage) usage = usageOf(chunk.usage, reportsCost);
    finish = chunk.choices?.[0]?.finish_reason ?? finish;
    const delta = chunk.choices?.[0]?.delta;
    if (!delta) return;
    if (delta.reasoning_content && reasoning.length < KEPT_REASONING) reasoning += delta.reasoning_content;
    if (delta.content) {
      content += delta.content;
      onDelta(delta.content);
    }
    for (const [position, call] of (delta.tool_calls ?? []).entries()) {
      const index = call.index ?? position;
      let current = open.get(index);
      if (!current || (call.id && current.id && call.id !== current.id)) {
        current = { name: "", arguments: "" };
        calls.push(current);
        open.set(index, current);
      }
      if (call.id) current.id = call.id;
      if (call.function?.name) current.name += call.function.name;
      const args = call.function?.arguments;
      if (args !== undefined) current.arguments += typeof args === "string" ? args : JSON.stringify(args);
      if (call.extra_content && typeof call.extra_content === "object") current.extra = call.extra_content;
    }
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    lines.forEach(handle);
  }
  if (buffer) handle(buffer);

  const named = calls
    .map((call, index) => ({ call, index }))
    .filter(({ call }) => call.name)
    .map(({ call, index }) => ({ id: call.id ?? `call_${Date.now()}_${index}`, name: call.name, arguments: call.arguments || "{}", extra: call.extra }));
  const toolCalls: ToolCall[] = named.map(({ id, name, arguments: args }) => ({ id, name, arguments: args }));
  if (!content && !toolCalls.length) {
    // Name why: "length" with reasoning means the limit went to thinking, not that the provider failed.
    throw new EmptyResponseError(`${provider}: empty stream (finish=${finish ?? "none"}, reasoning=${reasoning.length}, out=${usage.outputTokens})`, provider, finish === "length", usage);
  }
  const raw = returned(provider, reasoning, named);
  return {
    message: { role: "assistant", content: content || null, toolCalls: toolCalls.length ? toolCalls : undefined, ...(raw ? { raw } : {}) },
    usage,
  };
}

/** What the provider wants back with this answer, or undefined when nothing: only an answer with tool calls needs it. */
function returned(provider: string, reasoning: string, calls: readonly { id: string; extra?: Record<string, unknown> }[]): ChatMessage["raw"] {
  if (!calls.length) return undefined;
  const extras = Object.fromEntries(calls.filter((call) => call.extra).map((call) => [call.id, call.extra as Record<string, unknown>]));
  const content: ReturnedContent = { ...(reasoning ? { reasoning: reasoning.slice(0, KEPT_REASONING) } : {}), ...(Object.keys(extras).length ? { extras } : {}) };
  return Object.keys(content).length ? { provider, content } : undefined;
}

function returnedOf(message: ChatMessage, provider: string | undefined): ReturnedContent {
  if (!provider || message.raw?.provider !== provider) return {};
  const content = message.raw.content;
  return content && typeof content === "object" ? (content as ReturnedContent) : {};
}

/**
 * Mistral models reject any tool-call id that is not exactly nine letters or digits. The mapping is a
 * pure function of the id, so a call and its result still match, and stored history stays unchanged.
 */
export function shortId(id: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (const char of id) {
    a = Math.imul(a ^ char.charCodeAt(0), 0x01000193) >>> 0;
    b = Math.imul(b + char.charCodeAt(0), 0x85ebca6b) >>> 0;
  }
  return (a.toString(36).padStart(7, "0") + b.toString(36)).slice(0, 9).padEnd(9, "0");
}

/**
 * A message in the OpenAI format for `provider`. What this provider returned with it comes back unchanged (reasoning,
 * signatures); with `signatures`, a tool call without one (made by another model) gets Gemini's stand-in on the first
 * call of the message, which is the one Gemini checks.
 */
export function toWire(message: ChatMessage, mapId: (id: string) => string = (id) => id, provider?: string, signatures = false): Record<string, unknown> {
  if (message.role === "tool") {
    return { role: "tool", tool_call_id: message.toolCallId ? mapId(message.toolCallId) : message.toolCallId, content: message.content ?? "" };
  }
  const wire: Record<string, unknown> = { role: message.role, content: message.content ?? "" };
  if (message.toolCalls?.length) {
    const { reasoning, extras = {} } = returnedOf(message, provider);
    const signed = message.toolCalls.some((call) => extras[call.id]);
    wire.tool_calls = message.toolCalls.map((call, index) => {
      const extra = extras[call.id] ?? (signatures && !signed && index === 0 ? { google: { thought_signature: SKIP_SIGNATURE } } : undefined);
      return { id: mapId(call.id), type: "function", function: { name: call.name, arguments: wireArguments(call.arguments) }, ...(extra ? { extra_content: extra } : {}) };
    });
    if (reasoning) wire.reasoning_content = reasoning;
  }
  return wire;
}

export function fromWire(message: WireMessage, provider = ""): ChatMessage {
  const calls = (message.tool_calls ?? [])
    .filter((call) => call.function?.name)
    .map((call, index) => ({
      id: call.id ?? `call_${Date.now()}_${index}`,
      name: call.function?.name ?? "",
      arguments:
        typeof call.function?.arguments === "string" ? call.function.arguments : JSON.stringify(call.function?.arguments ?? {}),
      extra: call.extra_content && typeof call.extra_content === "object" ? call.extra_content : undefined,
    }));
  const toolCalls: ToolCall[] = calls.map(({ id, name, arguments: args }) => ({ id, name, arguments: args }));
  const raw = provider ? returned(provider, message.reasoning_content ?? "", calls) : undefined;
  return {
    role: "assistant",
    content: message.content ?? null,
    toolCalls: toolCalls.length ? toolCalls : undefined,
    ...(raw ? { raw } : {}),
  };
}
