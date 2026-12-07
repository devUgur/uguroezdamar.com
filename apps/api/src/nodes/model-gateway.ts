import { AGENTS } from "../agents/registry.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { type ChatMessage, type ChatRequest, ModelError, MODELS_BUSY, type ToolSpec } from "../models/port.ts";
import { ModelRouter, type RoutedResult } from "../models/router.ts";
import { anyStrict } from "../projects/policy.ts";
import { recordModelCall } from "../usage/ledger.ts";
import { budgetState } from "../work/limits.ts";
import { platformJob } from "./implement.ts";

/**
 * The platform's models for a coding CLI on a machine (dauerbetrieb-plan.md, D2). Claude Code in the job's container
 * speaks Anthropic's Messages API to this address, with the job's one-time source token as its key; the gateway turns
 * each request into one routed call: the role's alias, the project's data policy, the ticket's tier and the role's
 * quality floor, as for the cloud developer. So a machine whose plans are held back works on with the free models,
 * in a fresh checkout with its own tests, and every call lands in the same ledger. The money limits hold as in a stage of
 * the runtime (work/limits.ts, budgetState): a spent day leaves the free models, a ticket at its own limit gets no answer.
 *
 * Only an implementation job on the coder "platform" gets an answer; the token dies with the job (implement.ts).
 */

/** Requests of Claude Code carry the whole conversation; a ticket's run stays well below this. */
const MAX_BODY_BYTES = 6 * 1024 * 1024;
/** What the cloud developer asks for per turn; larger values are refused by several free providers. */
const MAX_TOKENS = 8_192;
/** While the router tries models the stream stays open with pings; Cloudflare closes an idle response after 100 s. */
const PING_MS = 15_000;
/** Marks a job that was told it goes on with free models; it is said once per job, not per call. */
const freeNoted = (jobId: string) => `gateway:budget-free:${jobId}`;

interface Block {
  type?: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

interface AnthropicBody {
  model?: unknown;
  system?: unknown;
  messages?: unknown;
  tools?: unknown;
  tool_choice?: unknown;
  max_tokens?: unknown;
  temperature?: unknown;
  stream?: unknown;
}

const blocksOf = (content: unknown): Block[] =>
  typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? (content.filter((item) => item && typeof item === "object") as Block[]) : [];

/** Text of blocks; what has no text (an image, a document) is named, not dropped silently. */
function textOf(content: unknown): string {
  return blocksOf(content)
    .map((block) => (block.type === "text" ? (block.text ?? "") : block.type === "image" || block.type === "document" ? `[${block.type === "image" ? "Bild" : "Dokument"} ausgelassen]` : ""))
    .filter(Boolean)
    .join("\n");
}

/** JSON Schema keywords that only describe the schema itself; some providers refuse them. */
function cleanSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cleanSchema);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([key]) => key !== "$schema").map(([key, entry]) => [key, cleanSchema(entry)]));
}

/** An Anthropic Messages request as the router's request; null when it is none. */
export function fromAnthropic(body: AnthropicBody): Omit<ChatRequest, "model"> | null {
  if (!Array.isArray(body.messages)) return null;
  const messages: ChatMessage[] = [];
  const system = textOf(body.system);
  if (system) messages.push({ role: "system", content: system });
  for (const entry of body.messages as { role?: unknown; content?: unknown }[]) {
    const blocks = blocksOf(entry?.content);
    if (entry?.role === "assistant") {
      const calls = blocks.filter((block) => block.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string");
      const text = blocks.filter((block) => block.type === "text").map((block) => block.text ?? "").join("").trim();
      messages.push({ role: "assistant", content: text || null, ...(calls.length ? { toolCalls: calls.map((call) => ({ id: call.id!, name: call.name!, arguments: JSON.stringify(call.input ?? {}) })) } : {}) });
      continue;
    }
    if (entry?.role !== "user") continue;
    // Results answer the calls of the turn before, so they come first; the user's text follows them.
    for (const block of blocks.filter((item) => item.type === "tool_result" && typeof item.tool_use_id === "string")) {
      const text = textOf(block.content) || (block.is_error ? "Fehler ohne Text" : "(leer)");
      messages.push({ role: "tool", toolCallId: block.tool_use_id!, content: block.is_error ? `Fehler: ${text}` : text });
    }
    const text = textOf(blocks.filter((block) => block.type !== "tool_result"));
    if (text) messages.push({ role: "user", content: text });
  }
  const tools: ToolSpec[] = (Array.isArray(body.tools) ? (body.tools as Record<string, unknown>[]) : [])
    // Anthropic's server tools (web search and the like) have a type and no schema: no other model can run them.
    .filter((tool) => typeof tool?.name === "string" && tool.input_schema && typeof tool.input_schema === "object")
    .map((tool) => ({ name: tool.name as string, description: typeof tool.description === "string" ? tool.description : "", parameters: cleanSchema(tool.input_schema) as Record<string, unknown> }));
  const choice = (body.tool_choice as { type?: unknown } | undefined)?.type;
  const requested = typeof body.max_tokens === "number" && body.max_tokens > 0 ? body.max_tokens : MAX_TOKENS;
  return {
    messages,
    ...(tools.length ? { tools } : {}),
    ...(choice === "none" ? { toolChoice: "none" as const } : {}),
    ...(typeof body.temperature === "number" ? { temperature: body.temperature } : {}),
    maxTokens: Math.min(requested, MAX_TOKENS),
  };
}

function parsedInput(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** The router's answer as an Anthropic message. The model's name is the one asked for, as Claude Code expects it. */
export function toAnthropic(result: Pick<RoutedResult, "message" | "usage">, model: string, id: string) {
  const text = typeof result.message.content === "string" ? result.message.content : "";
  const calls = result.message.toolCalls ?? [];
  const content = [
    ...(text ? [{ type: "text", text }] : []),
    ...calls.map((call) => ({ type: "tool_use", id: call.id, name: call.name, input: parsedInput(call.arguments) })),
  ];
  return {
    id,
    type: "message",
    role: "assistant",
    model,
    content: content.length ? content : [{ type: "text", text: "" }],
    stop_reason: calls.length ? "tool_use" : "end_turn",
    stop_sequence: null,
    usage: { input_tokens: result.usage.inputTokens, output_tokens: result.usage.outputTokens, ...(result.usage.cacheReadTokens ? { cache_read_input_tokens: result.usage.cacheReadTokens } : {}) },
  };
}

const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

/** A finished message as the events of Anthropic's stream, after message_start. */
export function streamEvents(message: ReturnType<typeof toAnthropic>): string {
  const parts: string[] = [];
  message.content.forEach((block, index) => {
    if (block.type === "tool_use") {
      const { input, ...head } = block as { type: string; id: string; name: string; input: unknown };
      parts.push(event("content_block_start", { type: "content_block_start", index, content_block: { ...head, input: {} } }));
      parts.push(event("content_block_delta", { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } }));
    } else {
      parts.push(event("content_block_start", { type: "content_block_start", index, content_block: { type: "text", text: "" } }));
      const text = (block as { text: string }).text;
      if (text) parts.push(event("content_block_delta", { type: "content_block_delta", index, delta: { type: "text_delta", text } }));
    }
    parts.push(event("content_block_stop", { type: "content_block_stop", index }));
  });
  parts.push(event("message_delta", { type: "message_delta", delta: { stop_reason: message.stop_reason, stop_sequence: null }, usage: { output_tokens: message.usage.output_tokens } }));
  parts.push(event("message_stop", { type: "message_stop" }));
  return parts.join("");
}

/** Anthropic's error types: "overloaded" makes Claude Code wait and try again, as for Anthropic itself. */
function errorOf(error: unknown): { status: number; type: string; message: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes(MODELS_BUSY)) return { status: 529, type: "overloaded_error", message };
  if (error instanceof ModelError && error.status === 400) return { status: 400, type: "invalid_request_error", message };
  return { status: 500, type: "api_error", message };
}

const anthropicError = (status: number, type: string, message: string) =>
  new Response(JSON.stringify({ type: "error", error: { type, message: message.slice(0, 2_000) } }), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function readBody(request: Request): Promise<AnthropicBody | null> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return null;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" ? (value as AnthropicBody) : null;
  } catch {
    return null;
  }
}

/**
 * POST /api/nodes/jobs/:id/model/v1/messages (and …/count_tokens). The job's source token is the only authority; any
 * other job, a finished one or a CLI other than "platform" gets the same "not found".
 */
export async function handleModelGateway(request: Request, env: Env, jobId: string, rest: string): Promise<Response> {
  const token = (request.headers.get("x-api-key") ?? request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const job = await platformJob(env, jobId, token);
  if (!job) return anthropicError(404, "not_found_error", "Nicht gefunden");
  const body = await readBody(request);
  if (!body) return anthropicError(400, "invalid_request_error", "Keine Anfrage im Format der Messages-API, oder zu groß.");
  if (rest === "/v1/messages/count_tokens") {
    // An estimate is all Claude Code needs to decide when to compact its context.
    return Response.json({ input_tokens: Math.ceil(JSON.stringify(body.messages ?? []).length / 4) + Math.ceil(JSON.stringify(body.system ?? "").length / 4) });
  }
  if (rest !== "/v1/messages") return anthropicError(404, "not_found_error", "Nicht gefunden");
  const chat = fromAnthropic(body);
  if (!chat) return anthropicError(400, "invalid_request_error", "messages fehlt.");

  const asked = typeof body.model === "string" ? body.model.slice(0, 80) : "platform";
  // Claude Code's small model writes titles and summaries in the background: the cheap alias, without the work floor.
  const background = /haiku/i.test(asked);
  const alias = background ? "worker-cheap" : (AGENTS[job.agentId]?.modelAlias ?? "coder");
  const scope = { tenantId: job.tenantId, agentId: job.agentId, threadId: job.threadId, taskId: job.taskId, projectId: job.projectId };
  const money = await budgetState(env, job.tenantId, job.agentId, job.projectId, job.taskId);
  if (money.stop) {
    // Terminal for Claude Code (no retry): the ticket has spent what the owner allows it.
    await emit(env, { ...scope, type: "budget_blocked", data: { scope: money.stop.scope, budget: money.stop.limitUsd, spent: money.stop.spentUsd, via: "platform" } });
    return anthropicError(403, "permission_error", money.stop.message);
  }
  if (money.freeOnly && !(await env.CONFIG.get(freeNoted(jobId)))) {
    await env.CONFIG.put(freeNoted(jobId), "1", { expirationTtl: 86_400 });
    await emit(env, { ...scope, type: "budget_free", data: { ...money.freeOnly, via: "platform" } });
  }
  const call = async (): Promise<RoutedResult> => {
    const started = Date.now();
    const base = { tenantId: job.tenantId, runId: job.runId, agentId: job.agentId, projectId: job.projectId, threadId: job.threadId, taskId: job.taskId, alias, strictPolicy: job.strict, plannedTier: job.tier, effectiveAlias: alias };
    try {
      const router = await ModelRouter.load(env, job.tenantId);
      const result = await router.chat(alias, chat, { privateContent: job.strict, tier: background ? null : job.tier, floor: !background, freeOnly: money.freeOnly !== null });
      await recordModelCall(env, { ...base, provider: result.target.provider, model: result.target.model, status: "ok", tokensIn: result.usage.inputTokens, tokensOut: result.usage.outputTokens, cacheReadTokens: result.usage.cacheReadTokens, price: result.price, priceSource: result.priceSource, costUsd: result.costUsd, uncachedUsd: result.uncachedUsd, latencyMs: Date.now() - started, keySource: result.keySource, attempts: result.attempts });
      if (!background) {
        await emit(env, { ...scope, type: "model_result", data: { model: `${result.target.provider}/${result.target.model}`, attempts: result.attempts.slice(-6), via: "platform" }, tokensIn: result.usage.inputTokens, tokensOut: result.usage.outputTokens, costUsd: result.costUsd });
      }
      return result;
    } catch (error) {
      await recordModelCall(env, { ...base, provider: "router", model: alias, status: "error", latencyMs: Date.now() - started, error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  };
  const id = `msg_${crypto.randomUUID().replace(/-/g, "")}`;

  if (body.stream !== true) {
    try {
      return Response.json(toAnthropic(await call(), asked, id));
    } catch (error) {
      const failed = errorOf(error);
      return anthropicError(failed.status, failed.type, failed.message);
    }
  }

  // Streamed: the head at once and pings while the router works, then the whole answer as its events.
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const encoder = new TextEncoder();
  const write = (text: string) => writer.write(encoder.encode(text)).catch(() => undefined);
  const work = (async () => {
    await write(event("message_start", { type: "message_start", message: { id, type: "message", role: "assistant", model: asked, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } }));
    const ping = setInterval(() => void write(event("ping", { type: "ping" })), PING_MS);
    try {
      await write(streamEvents(toAnthropic(await call(), asked, id)));
    } catch (error) {
      const failed = errorOf(error);
      await write(event("error", { type: "error", error: { type: failed.type, message: failed.message.slice(0, 2_000) } }));
    } finally {
      clearInterval(ping);
      await writer.close().catch(() => undefined);
    }
  })();
  // The open stream keeps the request alive until the answer is written (Workers and the Node host alike).
  void work;
  return new Response(stream.readable, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
}
