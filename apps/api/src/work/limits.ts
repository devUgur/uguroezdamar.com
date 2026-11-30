import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";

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

function startOfUtcDay(): number {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  return start.getTime();
}

export interface BudgetBlock {
  scope: "tenant" | "project" | "ticket";
  limitUsd: number;
  spentUsd: number;
  message: string;
}

/** The first money limit that is used up, or null. Checked before every stage of a run and before a ticket starts. */
export async function budgetBlock(env: Env, tenantId: string, projectId: string | null | undefined, taskId?: string | null): Promise<BudgetBlock | null> {
  const limits = await effectiveLimits(env, tenantId, projectId);
  const [day, ticket] = await Promise.all([
    env.DB.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS total, COALESCE(SUM(CASE WHEN project_id = ? THEN cost_usd ELSE 0 END), 0) AS project FROM model_calls WHERE tenant_id = ? AND ts >= ?")
      .bind(projectId ?? "", tenantId, startOfUtcDay()).first<{ total: number; project: number }>(),
    taskId
      ? env.DB.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS spent FROM model_calls WHERE tenant_id = ? AND task_id = ?").bind(tenantId, taskId).first<{ spent: number }>()
      : Promise.resolve(null),
  ]);
  const usd = (value: number) => `${value.toFixed(2)} $`;
  const total = Number(day?.total ?? 0);
  if (total >= limits.tenantDailyUsd) {
    return { scope: "tenant", limitUsd: limits.tenantDailyUsd, spentUsd: total, message: `Das Tagesbudget für alle Projekte (${usd(limits.tenantDailyUsd)}) ist aufgebraucht (${usd(total)}). Weiter geht es morgen oder mit einem höheren Limit.` };
  }
  const project = Number(day?.project ?? 0);
  if (projectId && limits.projectDailyUsd !== null && project >= limits.projectDailyUsd) {
    return { scope: "project", limitUsd: limits.projectDailyUsd, spentUsd: project, message: `Das Tagesbudget dieses Projekts (${usd(limits.projectDailyUsd)}) ist aufgebraucht (${usd(project)}).` };
  }
  const spent = Number(ticket?.spent ?? 0);
  if (taskId && spent >= limits.ticketUsd) {
    return { scope: "ticket", limitUsd: limits.ticketUsd, spentUsd: spent, message: `Dieses Ticket hat sein Budget von ${usd(limits.ticketUsd)} erreicht (${usd(spent)}). Erhöhe das Ticket-Limit oder zerlege das Ticket.` };
  }
  return null;
}

/** Why no further ticket may start right now, or null. Only tickets a step is working on count, not those waiting for Ugur. */
export async function capacityBlock(env: Env, tenantId: string, projectId: string | null | undefined): Promise<string | null> {
  const limits = await effectiveLimits(env, tenantId, projectId);
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN project_id = ? THEN 1 ELSE 0 END), 0) AS project FROM workflow_runs WHERE tenant_id = ? AND kind = 'delivery' AND status = 'running'",
  ).bind(projectId ?? "", tenantId).first<{ total: number; project: number }>();
  const total = Number(row?.total ?? 0);
  if (total >= limits.tenantParallel) return `Es laufen schon ${total} Tickets gleichzeitig (Obergrenze ${limits.tenantParallel}).`;
  const project = Number(row?.project ?? 0);
  if (projectId && project >= limits.projectParallel) return `In diesem Projekt läuft schon ${project === 1 ? "ein Ticket" : `${project} Tickets`} (Obergrenze ${limits.projectParallel}).`;
  return null;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function limitsView(env: Env, tenantId: string) {
  const [rows, day, running] = await Promise.all([
    env.DB.prepare("SELECT scope, scope_id, daily_usd, ticket_usd, max_parallel, version FROM work_limits WHERE tenant_id = ? ORDER BY scope DESC, scope_id").bind(tenantId).all<LimitRow>(),
    env.DB.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS total FROM model_calls WHERE tenant_id = ? AND ts >= ?").bind(tenantId, startOfUtcDay()).first<{ total: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM workflow_runs WHERE tenant_id = ? AND kind = 'delivery' AND status = 'running'").bind(tenantId).first<{ n: number }>(),
  ]);
  const tenant = rows.results.find((row) => row.scope === "tenant");
  return {
    defaults: DEFAULT_LIMITS,
    tenant: { dailyUsd: tenant?.daily_usd ?? null, ticketUsd: tenant?.ticket_usd ?? null, maxParallel: tenant?.max_parallel ?? null, version: tenant?.version ?? 0 },
    projects: rows.results.filter((row) => row.scope === "project").map((row) => ({ projectId: row.scope_id, dailyUsd: row.daily_usd, ticketUsd: row.ticket_usd, maxParallel: row.max_parallel, version: row.version })),
    today: { spentUsd: Number(day?.total ?? 0), runningTickets: Number(running?.n ?? 0) },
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
