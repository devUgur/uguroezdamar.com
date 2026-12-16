import { loadAgentSettings } from "../agents/settings.ts";
import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { spentToday, type SpentToday } from "../usage/daily.ts";
import { agentBudgets } from "../usage/summary.ts";
import { runtimeLimits } from "../usage/runtime-limits.ts";
import { overlappingAreas } from "../workflow/plan-draft.ts";
import { DELIVERY_FLOWS_SQL } from "../workflow/flows.ts";

/**
 * The owner's limits (office master plan, phase 1). Money: per day for the whole tenant and per project, and per
 * ticket. Work: how many tickets are implemented at the same time, overall and per project. A reached limit stops
 * new model calls and new tickets; nothing that already happened is undone. Runs on a node through a subscription
 * cost no dollars here and are therefore only held back by the parallel limits.
 */
export const DEFAULT_LIMITS = {
  tenant: { dailyUsd: 10, ticketUsd: 2, maxParallel: 3 },
  /** A project without its own row: no own money limit, one ticket at a time (no conflicting branches). */
  project: { dailyUsd: null as number | null, ticketUsd: null as number | null, maxParallel: 1 },
} as const;

/**
 * Tickets that name the paths they change (tasks.areas, ADR 0058, B5) may run this many at a time in a project without
 * its own limit; areaConflict keeps overlapping ones apart. A limit the owner set for the project always wins.
 */
export const PARALLEL_WITH_AREAS = 3;

/**
 * A running ticket flow holds a place only while a step works on it. A step that waits for Ugur's approval (a commit
 * touching CI, a new dependency) costs no model and no machine; on 07.12.2026 three such steps held all three places
 * of the team for a day, and every other project waited "for capacity". Areas still count (areaConflict): the branch
 * of a waiting ticket is open, so overlapping work stays apart. After the approval the step goes on even above the limit.
 */
const WORKING_SQL = `NOT EXISTS (SELECT 1 FROM workflow_steps s WHERE s.tenant_id = workflow_runs.tenant_id AND s.run_id = workflow_runs.id AND s.status = 'waiting_approval')`;

export const LIMIT_RANGES = { usd: { min: 0, max: 1_000 }, parallel: { min: 1, max: 20 } } as const;

interface LimitRow {
  scope: "tenant" | "project";
  scope_id: string;
  daily_usd: number | null;
  ticket_usd: number | null;
  max_parallel: number | null;
  version: number;
}

export interface EffectiveLimits {
  tenantDailyUsd: number;
  projectDailyUsd: number | null;
  ticketUsd: number;
  tenantParallel: number;
  projectParallel: number;
}

/** The limits that apply to work in a project (or at company level without one). */
export async function effectiveLimits(env: Env, tenantId: string, projectId: string | null | undefined): Promise<EffectiveLimits> {
  const { results } = await env.DB.prepare(
    "SELECT scope, scope_id, daily_usd, ticket_usd, max_parallel, version FROM work_limits WHERE tenant_id = ? AND ((scope = 'tenant' AND scope_id = '') OR (scope = 'project' AND scope_id = ?))",
  ).bind(tenantId, projectId ?? "").all<LimitRow>();
  const tenant = results.find((row) => row.scope === "tenant");
  const project = projectId ? results.find((row) => row.scope === "project") : undefined;
  return {
    tenantDailyUsd: tenant?.daily_usd ?? DEFAULT_LIMITS.tenant.dailyUsd,
    projectDailyUsd: project?.daily_usd ?? DEFAULT_LIMITS.project.dailyUsd,
    ticketUsd: project?.ticket_usd ?? tenant?.ticket_usd ?? DEFAULT_LIMITS.tenant.ticketUsd,
    tenantParallel: tenant?.max_parallel ?? DEFAULT_LIMITS.tenant.maxParallel,
    projectParallel: project?.max_parallel ?? DEFAULT_LIMITS.project.maxParallel,
  };
}

export interface BudgetBlock {
  scope: "tenant" | "project" | "ticket";
  limitUsd: number;
  spentUsd: number;
  message: string;
  /**
   * The day of the tenant or the project is spent: work goes on, but only on models that cost nothing (models/router.ts,
   * RouteOptions.freeOnly). A ticket at its own limit stops: the brake against one ticket that never ends.
   */
  freeOnly: boolean;
}

/** A block that stops work, not one that only leaves the paid models out. */
export function stops(block: BudgetBlock | null): BudgetBlock | null {
  return block && !block.freeOnly ? block : null;
}

/**
 * The first money limit that is used up, or null; a ticket at its own limit first, since that one stops. Checked before
 * every stage of a run and before a ticket starts.
 */
export async function budgetBlock(env: Env, tenantId: string, projectId: string | null | undefined, taskId?: string | null, known?: SpentToday): Promise<BudgetBlock | null> {
  const limits = await effectiveLimits(env, tenantId, projectId);
  const [day, ticket] = await Promise.all([
    known ?? spentToday(env, tenantId),
    taskId
      ? env.DB.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS spent FROM model_calls WHERE tenant_id = ? AND task_id = ?").bind(tenantId, taskId).first<{ spent: number }>()
      : Promise.resolve(null),
  ]);
  const usd = (value: number) => `${value.toFixed(2)} $`;
  const spent = Number(ticket?.spent ?? 0);
  if (taskId && spent >= limits.ticketUsd) {
    return { scope: "ticket", limitUsd: limits.ticketUsd, spentUsd: spent, freeOnly: false, message: `Dieses Ticket hat sein Budget von ${usd(limits.ticketUsd)} erreicht (${usd(spent)}). Erhöhe das Ticket-Limit oder zerlege das Ticket.` };
  }
  const total = day.totalUsd;
  if (total >= limits.tenantDailyUsd) {
    return { scope: "tenant", limitUsd: limits.tenantDailyUsd, spentUsd: total, freeOnly: true, message: `Das Tagesbudget für alle Projekte (${usd(limits.tenantDailyUsd)}) ist aufgebraucht (${usd(total)}). Bis morgen geht es nur mit kostenlosen Modellen weiter.` };
  }
  const project = projectId ? (day.byProject[projectId]?.costUsd ?? 0) : 0;
  if (projectId && limits.projectDailyUsd !== null && project >= limits.projectDailyUsd) {
    return { scope: "project", limitUsd: limits.projectDailyUsd, spentUsd: project, freeOnly: true, message: `Das Tagesbudget dieses Projekts (${usd(limits.projectDailyUsd)}) ist aufgebraucht (${usd(project)}). Bis morgen geht es nur mit kostenlosen Modellen weiter.` };
  }
  return null;
}

/** A spent day that leaves the agent the free models only: what it says once, and what the event carries. */
export interface FreeOnlyReason {
  scope: "agent" | BudgetBlock["scope"];
  budget: number;
  spent: number;
  text: string;
}

/** What money allows a step of an agent now: stop (a ticket at its own limit), go on with free models only, or as usual. */
export interface BudgetState {
  stop: BudgetBlock | null;
  freeOnly: FreeOnlyReason | null;
}

/**
 * The money check before a model is asked for an agent, the same in a stage of the runtime and in the gateway a machine
 * calls (nodes/model-gateway.ts). The agent's budget is its own setting, else its role's default (usage/summary.ts).
 */
export async function budgetState(env: Env, tenantId: string, agentId: string, projectId: string | null | undefined, taskId?: string | null, known?: SpentToday): Promise<BudgetState> {
  const [row, settings, day] = await Promise.all([
    env.DB.prepare("/* tenant:platform */ SELECT daily_budget_usd FROM agents WHERE id = ?").bind(agentId).first<{ daily_budget_usd: number }>(),
    loadAgentSettings(env, tenantId, agentId),
    known ?? spentToday(env, tenantId),
  ]);
  const blocked = await budgetBlock(env, tenantId, projectId, taskId, day);
  const stop = stops(blocked);
  if (stop) return { stop, freeOnly: null };
  const budget = settings.dailyBudgetUsd ?? row?.daily_budget_usd ?? 0.5;
  const spent = day.byAgent[agentId] ?? 0;
  if (spent >= budget) {
    return { stop: null, freeOnly: { scope: "agent", budget, spent, text: `Mein Tagesbudget von ${budget.toFixed(2)} $ ist aufgebraucht (${spent.toFixed(2)} $). Ich arbeite bis morgen mit kostenlosen Modellen weiter.` } };
  }
  return { stop: null, freeOnly: blocked ? { scope: blocked.scope, budget: blocked.limitUsd, spent: blocked.spentUsd, text: blocked.message } : null };
}

/** Why no further ticket may start right now, or null. Only tickets a step is working on count, not those waiting for Ugur (a run on waiting_owner, a step on an approval). */
export async function capacityBlock(env: Env, tenantId: string, projectId: string | null | undefined, areas: readonly string[] | null = null): Promise<string | null> {
  const limits = await effectiveLimits(env, tenantId, projectId);
  if (areas?.length && projectId) {
    const own = await env.DB.prepare("SELECT max_parallel FROM work_limits WHERE tenant_id = ? AND scope = 'project' AND scope_id = ?").bind(tenantId, projectId).first<{ max_parallel: number | null }>();
    if (own?.max_parallel == null) limits.projectParallel = PARALLEL_WITH_AREAS;
  }
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN project_id = ? THEN 1 ELSE 0 END), 0) AS project FROM workflow_runs WHERE tenant_id = ? AND kind IN ${DELIVERY_FLOWS_SQL} AND status = 'running' AND ${WORKING_SQL}`,
  ).bind(projectId ?? "", tenantId).first<{ total: number; project: number }>();
  const total = Number(row?.total ?? 0);
  if (total >= limits.tenantParallel) return `Es laufen schon ${total} Tickets gleichzeitig (Obergrenze ${limits.tenantParallel}).`;
  const project = Number(row?.project ?? 0);
  if (projectId && project >= limits.projectParallel) return `In diesem Projekt läuft schon ${project === 1 ? "ein Ticket" : `${project} Tickets`} (Obergrenze ${limits.projectParallel}).`;
  return null;
}

/**
 * Why this ticket may not start beside the tickets already running in its project, or null (ADR 0058, B5): it shares an
 * area with one of them, or one side does not know its areas. Overlapping work on two branches ends in a merge conflict.
 */
export async function areaConflict(env: Env, tenantId: string, projectId: string | null | undefined, areas: readonly string[] | null): Promise<string | null> {
  if (!projectId) return null;
  const { results } = await env.DB.prepare(
    `SELECT t.title, t.areas FROM workflow_runs r JOIN tasks t ON t.tenant_id = r.tenant_id AND t.id = r.task_id
      WHERE r.tenant_id = ? AND r.project_id = ? AND r.kind IN ${DELIVERY_FLOWS_SQL} AND r.status = 'running'`,
  ).bind(tenantId, projectId).all<{ title: string; areas: string | null }>();
  for (const running of results) {
    const theirs = parseAreas(running.areas);
    // Unknown on either side counts as overlapping, unless the owner allowed more than one ticket for the project:
    // then capacityBlock already applied his limit, as before areas existed.
    if (!areas?.length || !theirs?.length ? !(await ownParallel(env, tenantId, projectId)) : overlappingAreas(areas, theirs)) {
      return `Ändert dieselben Bereiche wie „${running.title}“, das gerade läuft; es folgt danach.`;
    }
  }
  return null;
}

async function ownParallel(env: Env, tenantId: string, projectId: string): Promise<boolean> {
  const own = await env.DB.prepare("SELECT max_parallel FROM work_limits WHERE tenant_id = ? AND scope = 'project' AND scope_id = ?").bind(tenantId, projectId).first<{ max_parallel: number | null }>();
  return Number(own?.max_parallel ?? 1) > 1;
}

/** tasks.areas as stored: a JSON array of paths, or null when unknown or unreadable. */
export function parseAreas(value: string | null | undefined): string[] | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : null;
  } catch {
    return null;
  }
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function limitsView(env: Env, tenantId: string) {
  const [rows, day, running, agents] = await Promise.all([
    env.DB.prepare("SELECT scope, scope_id, daily_usd, ticket_usd, max_parallel, version FROM work_limits WHERE tenant_id = ? ORDER BY scope DESC, scope_id").bind(tenantId).all<LimitRow>(),
    spentToday(env, tenantId),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM workflow_runs WHERE tenant_id = ? AND kind IN ${DELIVERY_FLOWS_SQL} AND status = 'running' AND ${WORKING_SQL}`).bind(tenantId).first<{ n: number }>(),
    agentBudgets(env, tenantId),
  ]);
  const tenant = rows.results.find((row) => row.scope === "tenant");
  return {
    defaults: DEFAULT_LIMITS,
    tenant: { dailyUsd: tenant?.daily_usd ?? null, ticketUsd: tenant?.ticket_usd ?? null, maxParallel: tenant?.max_parallel ?? null, version: tenant?.version ?? 0 },
    projects: rows.results.filter((row) => row.scope === "project").map((row) => ({ projectId: row.scope_id, dailyUsd: row.daily_usd, ticketUsd: row.ticket_usd, maxParallel: row.max_parallel, version: row.version })),
    today: {
      spentUsd: day.totalUsd,
      runningTickets: Number(running?.n ?? 0),
      byProject: Object.fromEntries(Object.entries(day.byProject).map(([id, project]) => [id, project.costUsd])),
    },
    agents,
    runtime: runtimeLimits(),
  };
}

const usdOrNull = (value: unknown): number | null | undefined =>
  value === null || value === undefined ? null : typeof value === "number" && Number.isFinite(value) && value >= LIMIT_RANGES.usd.min && value <= LIMIT_RANGES.usd.max ? value : undefined;

/** GET /api/limits and PUT /api/limits. Changing needs organization:write, which the portal grants only to the owner. */
export async function handleLimits(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (path !== "/api/limits") return null;
  if (request.method === "GET") return json(await limitsView(env, caller.tenantId));
  if (request.method !== "PUT") return json({ error: "Methode nicht erlaubt" }, 405);
  if (!caller.scopes.includes("organization:write")) return json({ error: "Nur der Owner darf Limits ändern." }, 403);

  let input: { projectId?: string | null; dailyUsd?: unknown; ticketUsd?: unknown; maxParallel?: unknown; version?: number };
  try {
    input = (await request.json()) as typeof input;
  } catch {
    return json({ error: "Ungültiger JSON-Body." }, 400);
  }
  const projectId = input.projectId ? String(input.projectId) : "";
  if (projectId) {
    const project = await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, projectId).first();
    if (!project) return json({ error: "Projekt nicht gefunden." }, 404);
  }
  const dailyUsd = usdOrNull(input.dailyUsd);
  const ticketUsd = usdOrNull(input.ticketUsd);
  if (dailyUsd === undefined || ticketUsd === undefined) return json({ error: `Beträge: ${LIMIT_RANGES.usd.min} bis ${LIMIT_RANGES.usd.max} $, oder leer für den Standard.` }, 400);
  const parallel = input.maxParallel ?? null;
  if (parallel !== null && (!Number.isInteger(parallel) || (parallel as number) < LIMIT_RANGES.parallel.min || (parallel as number) > LIMIT_RANGES.parallel.max)) {
    return json({ error: `Gleichzeitige Tickets: ${LIMIT_RANGES.parallel.min} bis ${LIMIT_RANGES.parallel.max}, oder leer für den Standard.` }, 400);
  }

  const scope = projectId ? "project" : "tenant";
  const current = await env.DB.prepare("SELECT version FROM work_limits WHERE tenant_id = ? AND scope = ? AND scope_id = ?").bind(caller.tenantId, scope, projectId).first<{ version: number }>();
  if ((input.version ?? 0) !== (current?.version ?? 0)) return json({ error: "Die Limits wurden zwischenzeitlich geändert. Bitte neu laden." }, 409);
  await env.DB.prepare(
    `INSERT INTO work_limits (tenant_id, scope, scope_id, daily_usd, ticket_usd, max_parallel, version, updated_by) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT (tenant_id, scope, scope_id) DO UPDATE SET daily_usd = excluded.daily_usd, ticket_usd = excluded.ticket_usd, max_parallel = excluded.max_parallel,
       version = work_limits.version + 1, updated_by = excluded.updated_by, updated_at = unixepoch()`,
  ).bind(caller.tenantId, scope, projectId, dailyUsd, ticketUsd, parallel, caller.actor).run();
  await emit(env, { tenantId: caller.tenantId, projectId: projectId || undefined, type: "limits_changed", data: { scope, dailyUsd, ticketUsd, maxParallel: parallel, by: caller.actor } });
  return json(await limitsView(env, caller.tenantId));
}
