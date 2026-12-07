import type { Env } from "../env.ts";
import { emit } from "../events.ts";

/**
 * Runs of the factory and the inventory they keep (ADR 0072; migration 0082). A run is one plan with one approval; its
 * resources are written before the provider is asked ("planned"), so a run that stops half-way has left nothing the
 * platform does not know of, and the teardown has a complete list to walk.
 */
export const RUN_KINDS = ["provision", "teardown"] as const;
export type RunKind = (typeof RUN_KINDS)[number];
export const RUN_STATUSES = ["planned", "running", "waiting", "done", "failed", "cancelled"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const RESOURCE_KINDS = ["repository", "project", "variables", "worker"] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];
export const RESOURCE_STATES = ["planned", "created", "removed", "archived", "kept", "failed"] as const;
export type ResourceState = (typeof RESOURCE_STATES)[number];
export type Provider = "github" | "cloudflare" | "platform";

export interface FactoryRun {
  id: string;
  tenantId: string;
  kind: RunKind;
  projectId: string | null;
  status: RunStatus;
  /** The step that runs next, or the one the run stopped at. */
  step: string | null;
  spec: unknown;
  plan: unknown;
  hash: string;
  note: string | null;
  createdBy: string | null;
  approvedBy: string | null;
  approvedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

interface RunRow {
  id: string;
  tenant_id: string;
  kind: RunKind;
  project_id: string | null;
  status: RunStatus;
  step: string | null;
  spec: string;
  plan: string;
  plan_hash: string;
  note: string | null;
  created_by: string | null;
  approved_by: string | null;
  approved_at: number | null;
  created_at: number;
  updated_at: number;
}

const RUN_COLUMNS = "id, tenant_id, kind, project_id, status, step, spec, plan, plan_hash, note, created_by, approved_by, approved_at, created_at, updated_at";

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const asRun = (row: RunRow): FactoryRun => ({
  id: row.id,
  tenantId: row.tenant_id,
  kind: row.kind,
  projectId: row.project_id,
  status: row.status,
  step: row.step,
  spec: parse(row.spec),
  plan: parse(row.plan),
  hash: row.plan_hash,
  note: row.note,
  createdBy: row.created_by,
  approvedBy: row.approved_by,
  approvedAt: row.approved_at === null ? null : Number(row.approved_at),
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
});

export async function createRun(env: Env, tenantId: string, input: { kind: RunKind; projectId: string | null; spec: unknown; plan: unknown; hash: string; actor: string }): Promise<FactoryRun> {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO factory_runs (id, tenant_id, kind, project_id, spec, plan, plan_hash, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, tenantId, input.kind, input.projectId, JSON.stringify(input.spec), JSON.stringify(input.plan), input.hash, input.actor)
    .run();
  const run = (await loadRun(env, tenantId, id)) as FactoryRun;
  await announce(env, run);
  return run;
}

export async function loadRun(env: Env, tenantId: string, id: string): Promise<FactoryRun | null> {
  const row = await env.DB.prepare(`SELECT ${RUN_COLUMNS} FROM factory_runs WHERE tenant_id = ? AND id = ?`).bind(tenantId, id).first<RunRow>();
  return row ? asRun(row) : null;
}

export async function listRuns(env: Env, tenantId: string, projectId = "", limit = 20): Promise<FactoryRun[]> {
  const { results } = await env.DB.prepare(`SELECT ${RUN_COLUMNS} FROM factory_runs WHERE tenant_id = ? AND (? = '' OR project_id = ?) ORDER BY created_at DESC, id LIMIT ?`)
    .bind(tenantId, projectId, projectId, limit)
    .all<RunRow>();
  return results.map(asRun);
}

/** Runs that wait for something outside (the first dev deployment), for the call that brings it. */
export async function waitingRuns(env: Env, tenantId: string, projectId: string): Promise<FactoryRun[]> {
  const { results } = await env.DB.prepare(`SELECT ${RUN_COLUMNS} FROM factory_runs WHERE tenant_id = ? AND project_id = ? AND status = 'waiting' ORDER BY created_at LIMIT 5`).bind(tenantId, projectId).all<RunRow>();
  return results.map(asRun);
}

async function announce(env: Env, run: FactoryRun): Promise<void> {
  await emit(env, { tenantId: run.tenantId, projectId: run.projectId ?? undefined, type: "factory_run", data: { runId: run.id, kind: run.kind, status: run.status, step: run.step, note: run.note } });
}

/** Changes a run and tells who listens. Returns the run as it then is. */
export async function setRun(env: Env, run: FactoryRun, change: { status?: RunStatus; step?: string | null; note?: string | null; projectId?: string | null }): Promise<FactoryRun> {
  const next = { ...run, ...change };
  await env.DB.prepare("UPDATE factory_runs SET status = ?, step = ?, note = ?, project_id = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?")
    .bind(next.status, next.step, next.note, next.projectId, run.tenantId, run.id)
    .run();
  await announce(env, next);
  return next;
}

/** The approval of exactly this plan; false when the run was approved, cancelled or changed in between. */
export async function approveRun(env: Env, run: FactoryRun, actor: string): Promise<boolean> {
  const result = await env.DB.prepare("UPDATE factory_runs SET status = 'running', approved_by = ?, approved_at = unixepoch(), updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status = 'planned' AND plan_hash = ?")
    .bind(actor, run.tenantId, run.id, run.hash)
    .run();
  return Number(result.meta.changes ?? 0) > 0;
}

export interface Resource {
  id: string;
  runId: string;
  projectId: string | null;
  kind: ResourceKind;
  provider: Provider;
  name: string;
  externalId: string | null;
  url: string | null;
  state: ResourceState;
  note: string | null;
  createdAt: number;
  updatedAt: number;
  removedAt: number | null;
}

interface ResourceRow {
  id: string;
  run_id: string;
  project_id: string | null;
  kind: ResourceKind;
  provider: Provider;
  name: string;
  external_id: string | null;
  url: string | null;
  state: ResourceState;
  note: string | null;
  created_at: number;
  updated_at: number;
  removed_at: number | null;
}

const RESOURCE_COLUMNS = "id, run_id, project_id, kind, provider, name, external_id, url, state, note, created_at, updated_at, removed_at";

const asResource = (row: ResourceRow): Resource => ({
  id: row.id,
  runId: row.run_id,
  projectId: row.project_id,
  kind: row.kind,
  provider: row.provider,
  name: row.name,
  externalId: row.external_id,
  url: row.url,
  state: row.state,
  note: row.note,
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
  removedAt: row.removed_at === null ? null : Number(row.removed_at),
});

/**
 * Notes a resource before its provider is asked. `fresh` says whether this call wrote the line: an attempt that finds
 * its own earlier line may take over what that attempt created; a first attempt that finds the thing already there
 * may not, because then it is somebody else's.
 */
export async function writeAhead(env: Env, run: FactoryRun, input: { kind: ResourceKind; provider: Provider; name: string; position: number }): Promise<{ resource: Resource; fresh: boolean }> {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO project_resources (id, tenant_id, run_id, project_id, kind, provider, name, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
    .bind(id, run.tenantId, run.id, run.projectId, input.kind, input.provider, input.name, input.position)
    .run();
  const row = await env.DB.prepare(`SELECT ${RESOURCE_COLUMNS} FROM project_resources WHERE tenant_id = ? AND run_id = ? AND kind = ? AND name = ?`).bind(run.tenantId, run.id, input.kind, input.name).first<ResourceRow>();
  const resource = asResource(row as ResourceRow);
  return { resource, fresh: resource.id === id };
}

export async function markResource(env: Env, tenantId: string, id: string, change: { state: ResourceState; externalId?: string | null; url?: string | null; note?: string | null }): Promise<void> {
  const gone = change.state === "removed" || change.state === "archived";
  await env.DB.prepare(
    `UPDATE project_resources SET state = ?, external_id = COALESCE(?, external_id), url = COALESCE(?, url), note = ?, updated_at = unixepoch(),
            removed_at = CASE WHEN ? = 1 THEN unixepoch() ELSE removed_at END WHERE tenant_id = ? AND id = ?`,
  )
    .bind(change.state, change.externalId ?? null, change.url ?? null, change.note ?? null, gone ? 1 : 0, tenantId, id)
    .run();
}

/** Once the project exists, everything the run made belongs to it. */
export async function adoptResources(env: Env, run: FactoryRun, projectId: string): Promise<void> {
  await env.DB.prepare("UPDATE project_resources SET project_id = ? WHERE tenant_id = ? AND run_id = ?").bind(projectId, run.tenantId, run.id).run();
}

export async function resourcesOfRun(env: Env, tenantId: string, runId: string): Promise<Resource[]> {
  const { results } = await env.DB.prepare(`SELECT ${RESOURCE_COLUMNS} FROM project_resources WHERE tenant_id = ? AND run_id = ? ORDER BY position, created_at`).bind(tenantId, runId).all<ResourceRow>();
  return results.map(asResource);
}

/** The inventory of a project: what the factory made for it, in the order it was made. */
export async function inventoryOf(env: Env, tenantId: string, projectId: string): Promise<Resource[]> {
  const { results } = await env.DB.prepare(`SELECT ${RESOURCE_COLUMNS} FROM project_resources WHERE tenant_id = ? AND project_id = ? ORDER BY position, created_at`).bind(tenantId, projectId).all<ResourceRow>();
  return results.map(asResource);
}
