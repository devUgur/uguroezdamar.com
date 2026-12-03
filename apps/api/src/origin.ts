import type { Env } from "./env.ts";
import { storedOptions, type NextOption } from "./work/choices.ts";

/**
 * Who produced an answer: the seat it was written at, the program and the model that wrote it, and what the run had
 * used by then. It is stored with the `message` event at the moment the answer is written, so it stays true when
 * seats are renamed or removed, models change or a conversation moves to another project. Everything in it is read
 * from the usage ledger (runs, model_calls), which every model call on every seat goes through (ADR 0057): there is no
 * second bookkeeping, only a copy of what counted when the answer was given.
 */
export interface Origin {
  runId: string;
  /** "cloud" or "node:<id>". */
  seatId: string;
  /** The seat's name at that time. */
  seat: string;
  /** The coding CLI that worked on a machine; absent when the platform called the model itself. */
  coder?: string;
  /** Who served the model that wrote the answer, and which one. Absent when no model call was recorded. */
  provider?: string;
  model?: string;
  /** Models that answered earlier in the same run (a fallback, a smaller model for a step); the last one wrote the answer. */
  earlier?: string[];
  /** The account of a CLI's sign-in, and whether it is a plan (no price per token) or an API key. */
  account?: string;
  plan?: boolean;
  modelCalls: number;
  toolCalls: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  /** From the start of the run to this answer. */
  durationMs: number;
  /** Where it ran technically (flow-plan.md, K1); absent when the host did not say. */
  runtime?: OriginRuntime;
}

/**
 * The runtime behind a seat: the platform's own host for the cloud seat (a Cloudflare Worker, the Node host), the
 * owner's machine for a machine seat. `environment` is the API's (production, dev, local), because a cloud answer from
 * api-dev and one from production look the same otherwise.
 */
export interface OriginRuntime {
  kind: "cloudflare-worker" | "node-host" | "machine";
  provider: string;
  environment: string;
  /** The host machine (Node host, owner's machine), when known. */
  machine?: string;
  /** Operating system and architecture of the owner's machine, e.g. "win32 x64". */
  system?: string;
  /** Where the platform keeps its data (the D1 location hint on Cloudflare). */
  dataRegion?: string;
}

interface RunRow {
  seat_id: string | null;
  coder: string | null;
  account: string | null;
  account_mode: string | null;
  started_at: number;
  model_calls: number;
  tool_calls: number;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number;
}

const CLOUD = "cloud";

/** The origin of what a run writes now; null for a run the ledger does not know. */
export async function originOf(env: Env, tenantId: string, runId: string, now = Date.now()): Promise<Origin | null> {
  const run = await env.DB.prepare(
    "SELECT seat_id, coder, account, account_mode, started_at, model_calls, tool_calls, tokens_in, tokens_out, cost_usd FROM runs WHERE tenant_id = ? AND id = ?",
  ).bind(tenantId, runId).first<RunRow>();
  if (!run) return null;
  const { results: calls } = await env.DB.prepare("SELECT provider, model FROM model_calls WHERE tenant_id = ? AND run_id = ? AND status = 'ok' ORDER BY id DESC LIMIT 100")
    .bind(tenantId, runId)
    .all<{ provider: string; model: string }>();
  const last = calls[0];
  const earlier = [...new Set(calls.slice(1).map((call) => call.model))].filter((model) => model !== last?.model);
  const nodeId = run.seat_id?.startsWith("node:") ? run.seat_id.slice(5) : null;
  const node = nodeId
    ? await env.DB.prepare("SELECT name, capabilities_json FROM execution_nodes WHERE tenant_id = ? AND id = ?").bind(tenantId, nodeId).first<{ name: string; capabilities_json: string | null }>()
    : null;
  const runtime = nodeId ? machineRuntime(env, node?.name, node?.capabilities_json ?? null) : hostRuntime(env);
  return {
    runId,
    seatId: nodeId ? `node:${nodeId}` : CLOUD,
    seat: nodeId ? (node?.name ?? "Rechner") : "Cloud",
    ...(run.coder ? { coder: run.coder } : {}),
    ...(last ? { provider: last.provider, model: last.model } : {}),
    ...(earlier.length ? { earlier } : {}),
    ...(run.account ? { account: run.account } : {}),
    ...(run.account_mode ? { plan: run.account_mode !== "api" } : {}),
    modelCalls: Number(run.model_calls ?? 0),
    toolCalls: Number(run.tool_calls ?? 0),
    tokensIn: Number(run.tokens_in ?? 0),
    tokensOut: Number(run.tokens_out ?? 0),
    costUsd: Number(run.cost_usd ?? 0),
    durationMs: Math.max(0, now - Number(run.started_at)),
    ...(runtime ? { runtime } : {}),
  };
}

/** The platform's own host, for answers of the cloud seat. */
function hostRuntime(env: Env): OriginRuntime | undefined {
  if (!env.HOST) return undefined;
  const region = env.STORAGE?.d1Region;
  return {
    kind: env.HOST.kind,
    provider: env.HOST.provider,
    environment: env.API_ENV || "unbekannt",
    ...(env.HOST.machine ? { machine: env.HOST.machine } : {}),
    ...(region && region !== "local" ? { dataRegion: region } : {}),
  };
}

/** The owner's machine, with the system its agent reports in its heartbeat (`capabilities.host`). */
function machineRuntime(env: Env, name: string | undefined, capabilities: string | null): OriginRuntime {
  let system: string | undefined;
  try {
    const host = (JSON.parse(capabilities ?? "null") as { host?: { platform?: unknown; architecture?: unknown } } | null)?.host;
    const parts = [host?.platform, host?.architecture].filter((part): part is string => typeof part === "string" && part.length > 0);
    if (parts.length) system = parts.join(" ").slice(0, 40);
  } catch {
    // A heartbeat without readable capabilities still names the machine.
  }
  return {
    kind: "machine",
    provider: "Docker",
    environment: env.API_ENV || "unbekannt",
    ...(name ? { machine: name } : {}),
    ...(system ? { system } : {}),
  };
}

/** An answer as the event log has it. */
export interface StoredAnswer {
  ts: number;
  text: string;
  by?: Origin;
  /** The choice under the answer (flow-plan K4). */
  next?: NextOption[];
  nextQuestion?: string;
}

/** The answers of a conversation, oldest first, with what was stored about each. */
export async function answersOf(env: Env, tenantId: string, threadId: string, limit = 300): Promise<StoredAnswer[]> {
  const { results } = await env.DB.prepare("SELECT ts, data FROM events WHERE tenant_id = ? AND thread_id = ? AND type = 'message' ORDER BY id DESC LIMIT ?")
    .bind(tenantId, threadId, limit)
    .all<{ ts: number; data: string | null }>();
  return results.reverse().flatMap((row) => {
    try {
      const data = JSON.parse(row.data ?? "{}") as { text?: unknown; by?: Origin; next?: unknown; nextQuestion?: unknown };
      const next = storedOptions(data.next);
      return typeof data.text === "string" ? [{ ts: Number(row.ts), text: data.text, ...(data.by ? { by: data.by } : {}), ...(next ? { next, ...(typeof data.nextQuestion === "string" ? { nextQuestion: data.nextQuestion } : {}) } : {}) }] : [];
    } catch {
      return [];
    }
  });
}

/**
 * The stored conversation with the time and origin of each answer. The conversation is what the model reads and knows
 * no origin; the event log has it. They are matched by the answer's text, newest first, each answer once, so two equal
 * answers get their own entries. An answer without a match (older than the log's page, or from before origins were
 * stored) simply has none.
 */
export function withOrigins<M extends { role: string; content: string | null }>(messages: readonly M[], answers: readonly StoredAnswer[]): (M & { at?: number; by?: Origin; next?: NextOption[]; nextQuestion?: string })[] {
  const open = [...answers];
  const out: (M & { at?: number; by?: Origin; next?: NextOption[]; nextQuestion?: string })[] = [...messages];
  for (let index = out.length - 1; index >= 0; index -= 1) {
    const message = out[index]!;
    const text = message.role === "assistant" ? message.content?.trim() : "";
    if (!text) continue;
    for (let at = open.length - 1; at >= 0; at -= 1) {
      const answer = open[at]!;
      if (answer.text.trim() !== text) continue;
      out[index] = { ...message, at: answer.ts, ...(answer.by ? { by: answer.by } : {}), ...(answer.next ? { next: answer.next } : {}), ...(answer.nextQuestion ? { nextQuestion: answer.nextQuestion } : {}) };
      open.splice(at, 1);
      break;
    }
  }
  return out;
}
