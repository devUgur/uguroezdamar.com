import type { Env } from "../env.ts";
import { dailyRows, spentToday, utcDay, utcDays, type DailyRow } from "./daily.ts";
import type { UsageFilter } from "./routes.ts";

/** What the usage page shows for a period, all of it from the daily sums: one query, however many calls there were. */
export interface Totals {
  costUsd: number;
  /** What the same calls would have cost without the prompt cache. */
  uncachedUsd: number;
  tokensIn: number;
  tokensOut: number;
  cacheReadTokens: number;
  calls: number;
  errors: number;
  avgLatencyMs: number | null;
}

export interface Group extends Totals {
  key: string | null;
  label: string | null;
  /** Cost per day, in the order of `days`. */
  costPerDay: number[];
  /** The same cost, split by another dimension: models of an agent, agents of a model. */
  parts: { key: string; label: string; costUsd: number; calls: number; tokensIn: number; tokensOut: number }[];
}

function totalsOf(rows: DailyRow[]): Totals {
  const sum = (pick: (row: DailyRow) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const timed = sum((row) => row.timedCalls);
  return {
    costUsd: sum((row) => row.costUsd),
    uncachedUsd: sum((row) => row.uncachedUsd),
    tokensIn: sum((row) => row.tokensIn),
    tokensOut: sum((row) => row.tokensOut),
    cacheReadTokens: sum((row) => row.cacheReadTokens),
    calls: sum((row) => row.calls),
    errors: sum((row) => row.errors),
    avgLatencyMs: timed ? Math.round(sum((row) => row.latencyMs) / timed) : null,
  };
}

function by(rows: DailyRow[], key: (row: DailyRow) => string): Map<string, DailyRow[]> {
  const groups = new Map<string, DailyRow[]>();
  for (const row of rows) {
    const id = key(row);
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

interface Dimension {
  key: (row: DailyRow) => string;
  label: (key: string) => string;
}

function grouped(rows: DailyRow[], days: string[], dimension: Dimension, split: Dimension): Group[] {
  const indexOf = new Map(days.map((day, index) => [day, index]));
  return [...by(rows, dimension.key)]
    .map(([key, members]): Group => {
      const costPerDay = days.map(() => 0);
      for (const row of members) {
        const index = indexOf.get(row.day);
        if (index !== undefined) costPerDay[index] = (costPerDay[index] ?? 0) + row.costUsd;
      }
      const parts = [...by(members, split.key)]
        .map(([part, partRows]) => ({ ...totalsOf(partRows), key: part }))
        .map(({ key: part, costUsd, calls, tokensIn, tokensOut }) => ({ key: part, label: split.label(part), costUsd, calls, tokensIn, tokensOut }))
        .sort((left, right) => right.costUsd - left.costUsd || right.calls - left.calls);
      return { key: key || null, label: key ? dimension.label(key) : null, ...totalsOf(members), costPerDay, parts };
    })
    .sort((left, right) => right.costUsd - left.costUsd || right.calls - left.calls);
}

export interface AgentBudget {
  agentId: string;
  agent: string;
  budgetUsd: number;
  /** "own": set for this employee; "role": the default it was created with. */
  source: "own" | "role";
  spentUsd: number;
  ratio: number;
  warning: boolean;
}

/** From this share of a budget on, it warns. */
const WARN_SHARE = 0.8;

/** Today's spend of every active agent against the budget that really holds it back: its own setting, else its default. */
export async function agentBudgets(env: Env, tenantId: string): Promise<AgentBudget[]> {
  const [agents, spent] = await Promise.all([
    env.DB.prepare(
      `SELECT a.id AS agentId, a.name AS agent, a.daily_budget_usd AS roleUsd, s.daily_budget_usd AS ownUsd
         FROM agents a LEFT JOIN agent_settings s ON s.agent_id = a.id AND s.tenant_id = ? WHERE a.active = 1 ORDER BY a.created_at`,
    )
      .bind(tenantId)
      .all<{ agentId: string; agent: string; roleUsd: number; ownUsd: number | null }>(),
    spentToday(env, tenantId),
  ]);
  return agents.results.map(({ agentId, agent, roleUsd, ownUsd }) => {
    const budgetUsd = Number(ownUsd ?? roleUsd);
    const spentUsd = spent.byAgent[agentId] ?? 0;
    const ratio = budgetUsd > 0 ? spentUsd / budgetUsd : 0;
    return { agentId, agent, budgetUsd, source: ownUsd === null ? "role" : "own", spentUsd, ratio, warning: ratio >= WARN_SHARE };
  });
}

export async function usageSummary(env: Env, tenantId: string, filter: UsageFilter) {
  const range = { from: utcDay(filter.from), to: utcDay(filter.to) };
  const days = utcDays(range.from, range.to);
  const [rows, agents, projects, runs, budgets] = await Promise.all([
    dailyRows(env, tenantId, { ...range, projectId: filter.projectId, agentId: filter.agentId, provider: filter.provider, model: filter.model }),
    env.DB.prepare("/* tenant:platform */ SELECT id, name FROM agents").all<{ id: string; name: string }>(),
    env.DB.prepare("SELECT id, name FROM projects WHERE tenant_id = ?").bind(tenantId).all<{ id: string; name: string }>(),
    env.DB.prepare(
      `SELECT COUNT(*) AS runs, SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) AS running FROM runs
        WHERE tenant_id = ? AND started_at >= ? AND started_at <= ? ${filter.projectId ? "AND project_id = ?" : ""} ${filter.agentId ? "AND agent_id = ?" : ""}`,
    )
      .bind(tenantId, filter.from, filter.to, ...(filter.projectId ? [filter.projectId] : []), ...(filter.agentId ? [filter.agentId] : []))
      .first<{ runs: number; running: number | null }>(),
    agentBudgets(env, tenantId),
  ]);
  const named = (list: { id: string; name: string }[], none: string) => {
    const names = new Map(list.map((entry) => [entry.id, entry.name]));
    return (key: string) => (key ? (names.get(key) ?? key) : none);
  };
  const agent: Dimension = { key: (row) => row.agentId, label: named(agents.results, "ohne Mitarbeiter") };
  const project: Dimension = { key: (row) => row.projectId, label: named(projects.results, "ohne Projekt") };
  const model: Dimension = { key: (row) => `${row.provider}/${row.model}`, label: (key) => key };
  const provider: Dimension = { key: (row) => row.provider, label: (key) => key };
  const dayRows = by(rows, (row) => row.day);
  return {
    filter,
    days,
    totals: totalsOf(rows),
    runs: { runs: Number(runs?.runs ?? 0), running: Number(runs?.running ?? 0) },
    byDay: days.filter((day) => dayRows.has(day)).map((day) => ({ day, ...totalsOf(dayRows.get(day) ?? []) })),
    byAgent: grouped(rows, days, agent, model),
    byModel: grouped(rows, days, model, agent),
    byProject: grouped(rows, days, project, agent),
    byProvider: grouped(rows, days, provider, model),
    budgets,
  };
}

/** The few numbers the board keeps on screen; asked for on every live update, so it reads only today's sums. */
export async function usageToday(env: Env, tenantId: string) {
  const [spent, running] = await Promise.all([
    spentToday(env, tenantId),
    env.DB.prepare("SELECT COUNT(*) AS running FROM runs WHERE tenant_id = ? AND status = 'running' AND started_at >= ?")
      .bind(tenantId, Date.parse(`${utcDay()}T00:00:00Z`))
      .first<{ running: number }>(),
  ]);
  return { costUsd: spent.totalUsd, calls: spent.calls, running: Number(running?.running ?? 0), byProject: spent.byProject };
}
