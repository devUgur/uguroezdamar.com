import { orderTrail } from "../work/order.ts";
import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { usageSummary, usageToday } from "./summary.ts";

/**
 * Read side of the usage ledger (plan stage 1): totals and breakdowns, the call and run tables, one run's trace and a
 * CSV export. Every query is scoped to the caller's tenant; filters only ever narrow it.
 */
const DAY_MS = 86_400_000;
const MAX_ROWS = 500;
/** A CSV export may hold more rows than a page. */
const MAX_EXPORT_ROWS = 10_000;
const ID = /^[A-Za-z0-9._:/@-]{1,120}$/;

export interface UsageFilter {
  from: number;
  to: number;
  projectId?: string;
  agentId?: string;
  provider?: string;
  model?: string;
  status?: string;
  /** `cloud` or `node:<id>`: where the run happened. */
  seatId?: string;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

/** Reads the filter from the query string. Dates are YYYY-MM-DD (UTC) or epoch milliseconds; default the last 30 days. */
export function parseFilter(params: URLSearchParams, now = Date.now()): UsageFilter {
  const time = (value: string | null, fallback: number, endOfDay = false): number => {
    if (!value) return fallback;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const start = Date.parse(`${value}T00:00:00Z`);
      return Number.isFinite(start) ? start + (endOfDay ? DAY_MS - 1 : 0) : fallback;
    }
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : fallback;
  };
  const text = (key: string): string | undefined => {
    const value = params.get(key)?.trim();
    return value && ID.test(value) ? value : undefined;
  };
  const to = time(params.get("to"), now, true);
  const from = Math.min(time(params.get("from"), to - 30 * DAY_MS), to);
  return { from, to, projectId: text("project"), agentId: text("agent"), provider: text("provider"), model: text("model"), status: text("status"), seatId: text("seat") };
}

/** WHERE clause for model_calls (alias c); always tenant and time first. */
function callWhere(tenantId: string, filter: UsageFilter): { sql: string; params: unknown[] } {
  const parts = ["c.tenant_id = ?", "c.ts >= ?", "c.ts <= ?"];
  const params: unknown[] = [tenantId, filter.from, filter.to];
  const add = (column: string, value: string | undefined) => {
    if (value === undefined) return;
    parts.push(`${column} = ?`);
    params.push(value);
  };
  add("c.project_id", filter.projectId);
  add("c.agent_id", filter.agentId);
  add("c.provider", filter.provider);
  add("c.model", filter.model);
  add("c.status", filter.status);
  return { sql: parts.join(" AND "), params };
}

export async function usageCalls(env: Env, tenantId: string, filter: UsageFilter, limit = 200) {
  const where = callWhere(tenantId, filter);
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.ts, c.run_id AS runId, c.agent_id AS agentId, COALESCE((SELECT name FROM agents a WHERE a.id = c.agent_id), c.agent_id) AS agent,
            c.project_id AS projectId, c.thread_id AS threadId, c.task_id AS taskId, c.step, c.alias, c.provider, c.model, c.status,
            c.tokens_in AS tokensIn, c.tokens_out AS tokensOut, c.cache_read_tokens AS cacheReadTokens, c.cache_write_tokens AS cacheWriteTokens,
            c.input_usd_per_m AS inputUsdPerM, c.output_usd_per_m AS outputUsdPerM, c.price_source AS priceSource, c.price_tier AS priceTier,
            c.cache_read_usd_per_m AS cacheReadUsdPerM, c.uncached_usd AS uncachedUsd, c.cost_usd AS costUsd,
            c.latency_ms AS latencyMs, c.first_token_ms AS firstTokenMs, c.key_source AS keySource, c.strict_policy AS strictPolicy,
            c.planned_tier AS plannedTier, c.effective_alias AS effectiveAlias, c.escalated AS escalated, c.error
       FROM model_calls c WHERE ${where.sql} ORDER BY c.ts DESC LIMIT ?`,
  )
    .bind(...where.params, Math.min(Math.max(limit, 1), MAX_EXPORT_ROWS))
    .all();
  return results;
}

const RUN_COLUMNS = `r.id, r.agent_id AS agentId, COALESCE((SELECT name FROM agents a WHERE a.id = r.agent_id), r.agent_id) AS agent, r.project_id AS projectId,
  r.thread_id AS threadId, r.task_id AS taskId, r.kind, r.status, r.started_at AS startedAt, r.ended_at AS endedAt, r.steps, r.model_calls AS modelCalls,
  r.tool_calls AS toolCalls, r.tokens_in AS tokensIn, r.tokens_out AS tokensOut, r.cost_usd AS costUsd, r.outcome,
  r.seat_id AS seatId, r.coder, r.account, r.account_mode AS accountMode, (SELECT title FROM tasks t WHERE t.tenant_id = r.tenant_id AND t.id = r.task_id) AS title,
  (SELECT c.model FROM model_calls c WHERE c.tenant_id = r.tenant_id AND c.run_id = r.id ORDER BY c.ts DESC, c.id DESC LIMIT 1) AS model`;

export async function usageRuns(env: Env, tenantId: string, filter: UsageFilter, limit = 100) {
  const parts = ["r.tenant_id = ?", "r.started_at >= ?", "r.started_at <= ?"];
  const params: unknown[] = [tenantId, filter.from, filter.to];
  for (const [column, value] of [["r.project_id", filter.projectId], ["r.agent_id", filter.agentId], ["r.status", filter.status]] as const) {
    if (value === undefined) continue;
    parts.push(`${column} = ?`);
    params.push(value);
  }
  if (filter.seatId === "cloud") parts.push("r.seat_id IS NULL");
  else if (filter.seatId) {
    parts.push("r.seat_id = ?");
    params.push(filter.seatId);
  }
  const { results } = await env.DB.prepare(
    `SELECT ${RUN_COLUMNS} FROM runs r WHERE ${parts.join(" AND ")} ORDER BY r.started_at DESC LIMIT ?`,
  )
    .bind(...params, Math.min(Math.max(limit, 1), MAX_ROWS))
    .all();
  return results;
}

/** One run with every model and tool call in order: the trace. */
export async function runTrace(env: Env, tenantId: string, runId: string) {
  const run = await env.DB.prepare(`SELECT ${RUN_COLUMNS} FROM runs r WHERE r.tenant_id = ? AND r.id = ?`).bind(tenantId, runId).first();
  if (!run) return null;
  const [calls, tools] = await Promise.all([
    env.DB.prepare(
      `SELECT id, ts, step, alias, provider, model, status, tokens_in AS tokensIn, tokens_out AS tokensOut, cache_read_tokens AS cacheReadTokens,
              cache_write_tokens AS cacheWriteTokens, cost_usd AS costUsd, uncached_usd AS uncachedUsd, price_source AS priceSource, price_tier AS priceTier, latency_ms AS latencyMs, first_token_ms AS firstTokenMs,
              key_source AS keySource, strict_policy AS strictPolicy, planned_tier AS plannedTier, effective_alias AS effectiveAlias,
              escalated, attempts, error
         FROM model_calls WHERE tenant_id = ? AND run_id = ? ORDER BY ts, id`,
    )
      .bind(tenantId, runId)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT id, ts, step, tool, args_preview AS argsPreview, ok, approval_id AS approvalId, duration_ms AS durationMs, result_preview AS resultPreview
         FROM tool_calls WHERE tenant_id = ? AND run_id = ? ORDER BY ts, id`,
    )
      .bind(tenantId, runId)
      .all(),
  ]);
  return {
    run,
    modelCalls: calls.results.map((row) => ({ ...row, attempts: typeof row.attempts === "string" ? (JSON.parse(row.attempts) as string[]) : [] })),
    toolCalls: tools.results,
  };
}

const CSV_COLUMNS = [
  "ts", "agent", "projectId", "runId", "step", "provider", "model", "status", "tokensIn", "tokensOut", "cacheReadTokens", "cacheWriteTokens",
  "inputUsdPerM", "outputUsdPerM", "cacheReadUsdPerM", "priceTier", "priceSource", "costUsd", "uncachedUsd", "latencyMs", "firstTokenMs", "keySource", "strictPolicy", "error",
] as const;

export function toCsv(rows: Record<string, unknown>[]): string {
  const cell = (value: unknown): string => {
    if (value === null || value === undefined) return "";
    const text = typeof value === "number" ? String(value) : String(value);
    // Leading =, +, - or @ would turn into a formula in spreadsheet programs.
    const safe = /^[=+\-@]/.test(text) && typeof value !== "number" ? `'${text}` : text;
    return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = rows.map((row) => CSV_COLUMNS.map((column) => cell(column === "ts" ? new Date(Number(row.ts)).toISOString() : row[column])).join(","));
  return [CSV_COLUMNS.join(","), ...lines].join("\n");
}

export async function handleUsage(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (request.method !== "GET" || !path.startsWith("/api/usage")) return null;
  const params = new URL(request.url).searchParams;
  const filter = parseFilter(params);
  const order = /^\/api\/usage\/orders\/(\d{1,15})$/.exec(path);
  if (order) {
    const trail = await orderTrail(env, caller.tenantId, Number(order[1]));
    return trail ? json(trail) : json({ error: "Diesen Auftrag gibt es nicht." }, 404);
  }
  if (path === "/api/usage/today") return json(await usageToday(env, caller.tenantId));
  if (path === "/api/usage/summary") return json(await usageSummary(env, caller.tenantId, filter));
  if (path === "/api/usage/calls") return json(await usageCalls(env, caller.tenantId, filter, Math.min(Number(params.get("limit") ?? 200) || 200, MAX_ROWS)));
  if (path === "/api/usage/runs") return json(await usageRuns(env, caller.tenantId, filter, Number(params.get("limit") ?? 100) || 100));
  if (path === "/api/usage/export.csv") {
    const rows = (await usageCalls(env, caller.tenantId, filter, MAX_EXPORT_ROWS)) as Record<string, unknown>[];
    return new Response(toCsv(rows), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="verbrauch-${new Date(filter.from).toISOString().slice(0, 10)}-${new Date(filter.to).toISOString().slice(0, 10)}.csv"`,
        "cache-control": "no-store",
      },
    });
  }
  const runMatch = path.match(/^\/api\/usage\/runs\/([0-9a-f-]{36})$/);
  if (runMatch) {
    const trace = await runTrace(env, caller.tenantId, runMatch[1] ?? "");
    return trace ? json(trace) : json({ error: "Lauf nicht gefunden." }, 404);
  }
  return json({ error: "Nicht gefunden" }, 404);
}
