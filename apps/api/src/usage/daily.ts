import type { Env } from "../env.ts";

/**
 * The daily sums of the ledger (table `usage_daily`, ADR 0053): one row per UTC day, agent, project and model. Every
 * question about money reads these, so its cost does not grow with the number of calls.
 */
export function utcDay(at: number = Date.now()): string {
  return new Date(at).toISOString().slice(0, 10);
}

/** Every UTC day from one to another, both included. */
export function utcDays(from: string, to: string): string[] {
  const days: string[] = [];
  for (let at = Date.parse(`${from}T00:00:00Z`); at <= Date.parse(`${to}T00:00:00Z`); at += 86_400_000) days.push(utcDay(at));
  return days;
}

export interface DailyRow {
  day: string;
  agentId: string;
  projectId: string;
  provider: string;
  model: string;
  calls: number;
  errors: number;
  tokensIn: number;
  tokensOut: number;
  cacheReadTokens: number;
  costUsd: number;
  uncachedUsd: number;
  latencyMs: number;
  timedCalls: number;
}

export interface DailyFilter {
  from: string;
  to: string;
  projectId?: string;
  agentId?: string;
  provider?: string;
  model?: string;
}

export async function dailyRows(env: Env, tenantId: string, filter: DailyFilter): Promise<DailyRow[]> {
  const parts = ["tenant_id = ?", "day >= ?", "day <= ?"];
  const params: unknown[] = [tenantId, filter.from, filter.to];
  for (const [column, value] of [["project_id", filter.projectId], ["agent_id", filter.agentId], ["provider", filter.provider], ["model", filter.model]] as const) {
    if (value === undefined) continue;
    parts.push(`${column} = ?`);
    params.push(value);
  }
  const { results } = await env.DB.prepare(
    `SELECT day, agent_id AS agentId, project_id AS projectId, provider, model, calls, errors, tokens_in AS tokensIn, tokens_out AS tokensOut,
            cache_read_tokens AS cacheReadTokens, cost_usd AS costUsd, uncached_usd AS uncachedUsd, latency_ms AS latencyMs, timed_calls AS timedCalls
       FROM usage_daily WHERE ${parts.join(" AND ")} ORDER BY day`,
  )
    .bind(...params)
    .all<Record<keyof DailyRow, string | number>>();
  // Postgres answers sums of BIGINT columns as text.
  return results.map((row) => ({
    day: String(row.day),
    agentId: String(row.agentId),
    projectId: String(row.projectId),
    provider: String(row.provider),
    model: String(row.model),
    calls: Number(row.calls),
    errors: Number(row.errors),
    tokensIn: Number(row.tokensIn),
    tokensOut: Number(row.tokensOut),
    cacheReadTokens: Number(row.cacheReadTokens),
    costUsd: Number(row.costUsd),
    uncachedUsd: Number(row.uncachedUsd),
    latencyMs: Number(row.latencyMs),
    timedCalls: Number(row.timedCalls),
  }));
}

export interface SpentToday {
  totalUsd: number;
  calls: number;
  byAgent: Record<string, number>;
  byProject: Record<string, { costUsd: number; calls: number }>;
}

/** Today's (UTC) spend of the tenant, per agent and per project: what every daily budget compares itself with. */
export async function spentToday(env: Env, tenantId: string): Promise<SpentToday> {
  const today = utcDay();
  const spent: SpentToday = { totalUsd: 0, calls: 0, byAgent: {}, byProject: {} };
  for (const row of await dailyRows(env, tenantId, { from: today, to: today })) {
    spent.totalUsd += row.costUsd;
    spent.calls += row.calls;
    if (row.agentId) spent.byAgent[row.agentId] = (spent.byAgent[row.agentId] ?? 0) + row.costUsd;
    if (row.projectId) {
      const project = (spent.byProject[row.projectId] ??= { costUsd: 0, calls: 0 });
      project.costUsd += row.costUsd;
      project.calls += row.calls;
    }
  }
  return spent;
}
