import type { Env } from "../env.ts";
import type { EffectivePrice } from "../models/pricing.ts";
import { utcDay } from "./daily.ts";

/**
 * The usage ledger (plan stage 1): runs, model calls and tool calls as rows. Writes never break a run: a failed
 * insert is logged and the agent carries on, because the ledger observes the run and must not steer it.
 */
export type RunKind = "chat" | "task" | "review";
export type RunStatus = "running" | "done" | "failed" | "stopped" | "step_limit";

export interface RunStart {
  id: string;
  tenantId: string;
  agentId: string;
  projectId?: string;
  threadId?: string;
  taskId?: string;
  kind: RunKind;
  startedAt: number;
  /** Where the work happens: node:<node id> for a machine; left out for the cloud (work/seats.ts). */
  seatId?: string;
  /** A coding CLI on a machine did the run: which one, and behind which account (ADR 0057). */
  coder?: string;
  account?: { label: string; mode: string };
  /** The owner's order this run follows from: the event of his message (work/order.ts, E12). */
  orderId?: number | null;
}

export interface ModelCallRecord {
  tenantId: string;
  runId?: string;
  agentId?: string;
  projectId?: string;
  threadId?: string;
  taskId?: string;
  step?: number;
  alias?: string;
  provider: string;
  model: string;
  status: "ok" | "error";
  tokensIn?: number;
  tokensOut?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  price?: EffectivePrice;
  priceSource?: string;
  costUsd?: number;
  /** Cost without the prompt cache; missing: the same as costUsd. */
  uncachedUsd?: number;
  latencyMs?: number;
  firstTokenMs?: number | null;
  keySource?: string | null;
  strictPolicy?: boolean;
  attempts?: string[];
  error?: string | null;
  plannedTier?: string | null;
  effectiveAlias?: string | null;
  escalated?: boolean;
}

export interface ToolCallRecord {
  tenantId: string;
  runId?: string;
  agentId?: string;
  projectId?: string;
  step?: number;
  tool: string;
  argsPreview?: string;
  ok: boolean;
  approvalId?: string | null;
  durationMs?: number | null;
  resultPreview?: string | null;
}

async function safely(what: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.error(`usage ledger: ${what} failed`, error instanceof Error ? error.message : error);
  }
}

export function startRun(env: Env, run: RunStart): Promise<void> {
  return safely("start run", () =>
    env.DB.prepare("INSERT OR IGNORE INTO runs (id, tenant_id, agent_id, project_id, thread_id, task_id, kind, started_at, seat_id, coder, account, account_mode, order_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(run.id, run.tenantId, run.agentId, run.projectId || null, run.threadId ?? null, run.taskId ?? null, run.kind, run.startedAt, run.seatId ?? null, run.coder ?? null, run.account?.label ?? null, run.account?.mode ?? null, run.orderId ?? null)
      .run(),
  );
}

/**
 * Where a run happens became known after it began: a machine takes a conversation's turn, with its CLI and account, or
 * gives it back to the cloud (null).
 */
export function setRunSeat(env: Env, tenantId: string, runId: string, seatId: string | null, by?: { coder: string; account: { label: string; mode: string } }): Promise<void> {
  return safely("run seat", () =>
    env.DB.prepare("UPDATE runs SET seat_id = ?, coder = ?, account = ?, account_mode = ? WHERE tenant_id = ? AND id = ?")
      .bind(seatId, seatId ? (by?.coder ?? null) : null, seatId ? (by?.account.label ?? null) : null, seatId ? (by?.account.mode ?? null) : null, tenantId, runId)
      .run(),
  );
}

/** A run without a model call for this long has no host any more; nothing waits that long (approvals expire sooner). */
export const ABANDONED_RUN_MS = 24 * 60 * 60_000;

/**
 * Runs the ledger still shows as running although nothing happened for a day: their host ended without writing the
 * end (a deploy, a lost machine, a failed write of finishRun). They end here with the reason, so the activity view,
 * the seats and the numbers do not carry runs that no longer exist. Returns how many it closed.
 */
export async function closeAbandonedRuns(env: Env, now = Date.now()): Promise<number> {
  const before = now - ABANDONED_RUN_MS;
  const result = await env.DB.prepare(
    `UPDATE runs SET status = 'failed', ended_at = ?, outcome = COALESCE(outcome, 'Ohne Abschluss beendet: seit über 24 Stunden keine Meldung.')
     WHERE status = 'running' AND started_at < ?
       AND NOT EXISTS (SELECT 1 FROM model_calls c WHERE c.tenant_id = runs.tenant_id AND c.run_id = runs.id AND c.ts >= ?)`,
  ).bind(now, before, before).run();
  return result.meta?.changes ?? 0;
}

export function finishRun(env: Env, tenantId: string, runId: string, status: Exclude<RunStatus, "running">, fields: { steps?: number; stages?: number; outcome?: string }): Promise<void> {
  return safely("finish run", () =>
    env.DB.prepare(
      "UPDATE runs SET status = ?, ended_at = ?, steps = COALESCE(?, steps), stages = COALESCE(?, stages), outcome = ? WHERE tenant_id = ? AND id = ? AND status = 'running'",
    )
      .bind(status, Date.now(), fields.steps ?? null, fields.stages ?? null, fields.outcome?.slice(0, 500) ?? null, tenantId, runId)
      .run(),
  );
}

export function recordModelCall(env: Env, call: ModelCallRecord): Promise<void> {
  return safely("model call", async () => {
    const now = Date.now();
    const cost = call.costUsd ?? 0;
    const uncached = call.uncachedUsd ?? cost;
    const statements = [
      env.DB.prepare(
        `INSERT INTO model_calls (tenant_id, run_id, agent_id, project_id, thread_id, task_id, step, alias, provider, model, status, tokens_in, tokens_out,
           cache_read_tokens, cache_write_tokens, input_usd_per_m, output_usd_per_m, price_source, cost_usd, latency_ms, first_token_ms, key_source, strict_policy, attempts, error, planned_tier, effective_alias, escalated,
           cache_read_usd_per_m, cache_write_usd_per_m, price_tier, uncached_usd, ts)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        call.tenantId, call.runId ?? null, call.agentId ?? null, call.projectId || null, call.threadId ?? null, call.taskId ?? null, call.step ?? null,
        call.alias ?? null, call.provider, call.model, call.status, call.tokensIn ?? 0, call.tokensOut ?? 0, call.cacheReadTokens ?? 0, call.cacheWriteTokens ?? 0,
        call.price?.inputUsdPerM ?? 0, call.price?.outputUsdPerM ?? 0, call.priceSource ?? "catalog", cost, call.latencyMs ?? null, call.firstTokenMs ?? null,
        call.keySource ?? null, call.strictPolicy ? 1 : 0, call.attempts ? JSON.stringify(call.attempts) : null, call.error?.slice(0, 1_000) ?? null,
        call.plannedTier ?? null, call.effectiveAlias ?? null, call.escalated ? 1 : 0,
        call.price?.cacheReadUsdPerM ?? null, call.price?.cacheWriteUsdPerM ?? null, call.price?.tier ?? null, uncached, now,
      ),
      env.DB.prepare(
        `INSERT INTO usage_daily (tenant_id, day, agent_id, project_id, provider, model, calls, errors, tokens_in, tokens_out, cache_read_tokens, cache_write_tokens, cost_usd, uncached_usd, latency_ms, timed_calls)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, day, agent_id, project_id, provider, model) DO UPDATE SET
           calls = usage_daily.calls + 1, errors = usage_daily.errors + excluded.errors,
           tokens_in = usage_daily.tokens_in + excluded.tokens_in, tokens_out = usage_daily.tokens_out + excluded.tokens_out,
           cache_read_tokens = usage_daily.cache_read_tokens + excluded.cache_read_tokens, cache_write_tokens = usage_daily.cache_write_tokens + excluded.cache_write_tokens,
           cost_usd = usage_daily.cost_usd + excluded.cost_usd, uncached_usd = usage_daily.uncached_usd + excluded.uncached_usd,
           latency_ms = usage_daily.latency_ms + excluded.latency_ms, timed_calls = usage_daily.timed_calls + excluded.timed_calls`,
      ).bind(
        call.tenantId, utcDay(now), call.agentId ?? "", call.projectId || "", call.provider, call.model, call.status === "error" ? 1 : 0,
        call.tokensIn ?? 0, call.tokensOut ?? 0, call.cacheReadTokens ?? 0, call.cacheWriteTokens ?? 0, cost, uncached,
        call.latencyMs ?? 0, call.latencyMs === undefined ? 0 : 1,
      ),
    ];
    if (call.runId) {
      statements.push(
        env.DB.prepare(
          "UPDATE runs SET model_calls = model_calls + 1, tokens_in = tokens_in + ?, tokens_out = tokens_out + ?, cost_usd = cost_usd + ?, steps = MAX(steps, COALESCE(?, steps)) WHERE tenant_id = ? AND id = ?",
        ).bind(call.tokensIn ?? 0, call.tokensOut ?? 0, cost, call.step ?? null, call.tenantId, call.runId),
      );
    }
    await env.DB.batch(statements);
  });
}

export function recordToolCall(env: Env, call: ToolCallRecord): Promise<void> {
  return safely("tool call", async () => {
    const statements = [
      env.DB.prepare(
        "INSERT INTO tool_calls (tenant_id, run_id, agent_id, project_id, step, tool, args_preview, ok, approval_id, duration_ms, result_preview, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ).bind(
        call.tenantId, call.runId ?? null, call.agentId ?? null, call.projectId || null, call.step ?? null, call.tool, call.argsPreview?.slice(0, 600) ?? null,
        call.ok ? 1 : 0, call.approvalId ?? null, call.durationMs ?? null, call.resultPreview?.slice(0, 600) ?? null, Date.now(),
      ),
    ];
    if (call.runId) statements.push(env.DB.prepare("UPDATE runs SET tool_calls = tool_calls + 1 WHERE tenant_id = ? AND id = ?").bind(call.tenantId, call.runId));
    await env.DB.batch(statements);
  });
}
