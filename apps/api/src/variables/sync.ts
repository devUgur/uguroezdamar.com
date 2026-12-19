import type { Env } from "../env.ts";
import { keyStoreConfigured } from "../models/credentials.ts";
import { WORK_BRANCH } from "../tools/github.ts";
import { VaultError } from "./crypto.ts";
import { deliver, markersOf, recordAudit, type Target, TARGETS } from "./store.ts";

/**
 * Passing the vault's variables on to Vercel (ADR 0077). An app on Vercel is built and run with the variables its
 * Vercel project holds, so without this every value is kept in two places by hand. The platform writes the values of
 * one stage into the app's Vercel project and remembers, by name, what it wrote: only those names are ever removed
 * there again. Values go to api.vercel.com and nowhere else; nothing here logs or returns one.
 *
 * The access is itself in the vault: VERCEL_TOKEN, and VERCEL_TEAM_ID for a team's project, on the project or in a
 * group it includes.
 */
export const VERCEL_API = "https://api.vercel.com";
export const VERCEL_ACCESS = ["VERCEL_TOKEN", "VERCEL_TEAM_ID"] as const;
/** Access to hosters is for the platform: it is never passed on as a variable of the app. */
export const NEVER_PASSED_ON: ReadonlySet<string> = new Set([...VERCEL_ACCESS, "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]);
/** Vercel takes several variables in one request; kept well below what one Worker request may send out. */
const BATCH = 40;

/** Where a stage of the vault lands at Vercel: production, the work branch's preview, or every preview. */
export function vercelScope(stage: Target): { target: "production" | "preview"; gitBranch: string | null } {
  if (stage === "production") return { target: "production", gitBranch: null };
  return { target: "preview", gitBranch: stage === "development" ? WORK_BRANCH : null };
}

export interface SyncSettings {
  auto: boolean;
  stages: Target[];
  updatedBy: string | null;
  updatedAt: number | null;
}

export interface AppPlan {
  app: string;
  vercelProject: string;
  stage: Target;
  /** Names that are written: new at Vercel, or changed in the vault since they were last written. */
  set: string[];
  /** Names the platform wrote earlier that the vault no longer holds for this stage: removed at Vercel. */
  remove: string[];
  unchanged: string[];
  /** Names at Vercel in this scope that the platform never wrote: left alone. */
  foreign: string[];
}

export interface SyncResult {
  applied: boolean;
  plans: AppPlan[];
  /** Why nothing could be planned: no app on Vercel, no access. */
  blocked?: string;
}

interface RemoteEnv {
  id: string;
  key: string;
  target?: string[] | string;
  gitBranch?: string | null;
}

const parseStages = (text: string | null): Target[] => {
  try {
    const value: unknown = JSON.parse(text ?? "[]");
    return Array.isArray(value) ? TARGETS.filter((stage) => value.includes(stage)) : [];
  } catch {
    return [];
  }
};

export async function syncSettings(env: Env, tenantId: string, projectId: string): Promise<SyncSettings> {
  const row = await env.DB.prepare("SELECT auto, stages, updated_by, updated_at FROM variable_sync_settings WHERE tenant_id = ? AND project_id = ?").bind(tenantId, projectId).first<{ auto: number; stages: string; updated_by: string | null; updated_at: number }>();
  return row ? { auto: Boolean(row.auto), stages: parseStages(row.stages), updatedBy: row.updated_by, updatedAt: Number(row.updated_at) } : { auto: false, stages: [...TARGETS], updatedBy: null, updatedAt: null };
}

export async function setSyncSettings(env: Env, tenantId: string, actor: string, projectId: string, input: { auto?: unknown; stages?: unknown }): Promise<SyncSettings> {
  const before = await syncSettings(env, tenantId, projectId);
  if (input.auto !== undefined && typeof input.auto !== "boolean") throw new VaultError("auto: true oder false", 400);
  const stages = input.stages === undefined ? before.stages : Array.isArray(input.stages) ? TARGETS.filter((stage) => (input.stages as unknown[]).includes(stage)) : null;
  if (!stages || (Array.isArray(input.stages) && stages.length !== input.stages.length)) throw new VaultError(`stages: eine Liste aus ${TARGETS.join(", ")}`, 400);
  const auto = input.auto === undefined ? before.auto : input.auto;
  await env.DB.prepare(
    `INSERT INTO variable_sync_settings (tenant_id, project_id, auto, stages, updated_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, project_id) DO UPDATE SET auto = excluded.auto, stages = excluded.stages, updated_by = excluded.updated_by, updated_at = unixepoch()`,
  )
    .bind(tenantId, projectId, auto ? 1 : 0, JSON.stringify(stages), actor.slice(0, 200))
    .run();
  await recordAudit(env, tenantId, { kind: "project", id: projectId }, { action: "sync_settings", actor, detail: `Abgleich ${auto ? "automatisch" : "auf Wunsch"}: ${stages.join(", ") || "keine Stufe"}` });
  return syncSettings(env, tenantId, projectId);
}

/** The project's apps that run on Vercel, from its manifest (ADR 0063). */
async function vercelApps(env: Env, tenantId: string, projectId: string): Promise<{ app: string; vercelProject: string }[]> {
  const { results } = await env.DB.prepare("SELECT app, vercel_project FROM project_apps WHERE tenant_id = ? AND project_id = ? AND target = 'vercel' AND vercel_project IS NOT NULL ORDER BY position, app")
    .bind(tenantId, projectId)
    .all<{ app: string; vercel_project: string }>();
  return results.map((row) => ({ app: row.app, vercelProject: row.vercel_project }));
}

async function stateOf(env: Env, tenantId: string, projectId: string): Promise<Map<string, string>> {
  const { results } = await env.DB.prepare("SELECT app, stage, name, marker FROM variable_sync_state WHERE tenant_id = ? AND project_id = ?").bind(tenantId, projectId).all<{ app: string; stage: string; name: string; marker: string }>();
  return new Map(results.map((row) => [`${row.app}\n${row.stage}\n${row.name}`, row.marker]));
}

interface Access {
  token: string;
  teamId: string | null;
}

async function vercel<T>(access: Access, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const url = new URL(`${VERCEL_API}${path}`);
  if (access.teamId) url.searchParams.set("teamId", access.teamId);
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method ?? "GET",
      headers: { authorization: `Bearer ${access.token}`, ...(init.body === undefined ? {} : { "content-type": "application/json" }) },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  } catch {
    throw new VaultError("Vercel ist nicht erreichbar.", 502);
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: { code?: string; message?: string } }) | null;
  // Vercel's own message says what is wrong (a missing project, a token without access); it never holds a value.
  if (!response.ok) throw new VaultError(`Vercel lehnt ab (HTTP ${response.status}${data?.error?.code ? `, ${data.error.code}` : ""}).`, response.status === 401 || response.status === 403 ? 409 : 502);
  return data as T;
}

const inScope = (entry: RemoteEnv, scope: ReturnType<typeof vercelScope>): boolean => {
  const targets = Array.isArray(entry.target) ? entry.target : entry.target ? [entry.target] : [];
  return targets.length === 1 && targets[0] === scope.target && (entry.gitBranch ?? null) === scope.gitBranch;
};

/**
 * Compares the vault with Vercel for every app of the project on Vercel and, with `apply`, makes Vercel equal.
 * Reads values only with `apply`; the plan needs names and markers alone.
 */
export async function syncProject(env: Env, tenantId: string, projectId: string, actor: string, options: { stages?: readonly Target[]; apply: boolean }): Promise<SyncResult> {
  const apps = await vercelApps(env, tenantId, projectId);
  if (!apps.length) return { applied: false, plans: [], blocked: "Das Manifest des Projekts nennt keine App mit target vercel und Vercel-Projekt." };
  const stages = options.stages?.length ? options.stages : (await syncSettings(env, tenantId, projectId)).stages;
  // The access is read once, from the first stage: a token is the same for all of them or it is not this project's.
  const first = stages[0];
  if (!first) return { applied: false, plans: [], blocked: "Keine Stufe gewählt." };
  const accessValues = await deliver(env, tenantId, projectId, first, `${actor} (sync, Zugang)`);
  const token = accessValues.find((entry) => entry.name === VERCEL_ACCESS[0])?.value;
  if (!token) return { applied: false, plans: [], blocked: `Im Tresor des Projekts fehlt ${VERCEL_ACCESS[0]} (am Projekt oder in einer eingebundenen Gruppe).` };
  const access: Access = { token, teamId: accessValues.find((entry) => entry.name === VERCEL_ACCESS[1])?.value ?? null };

  const state = await stateOf(env, tenantId, projectId);
  const plans: AppPlan[] = [];
  for (const stage of stages) {
    const scope = vercelScope(stage);
    const markers = await markersOf(env, tenantId, projectId, stage);
    for (const name of NEVER_PASSED_ON) markers.delete(name);
    const values = options.apply ? new Map((await deliver(env, tenantId, projectId, stage, `${actor} (sync)`)).map((entry) => [entry.name, entry])) : null;
    for (const { app, vercelProject } of apps) {
      const remote = (await vercel<{ envs?: RemoteEnv[] }>(access, `/v9/projects/${encodeURIComponent(vercelProject)}/env`)).envs?.filter((entry) => inScope(entry, scope)) ?? [];
      const remoteByKey = new Map(remote.map((entry) => [entry.key, entry]));
      const written = (name: string) => state.get(`${app}\n${stage}\n${name}`);
      const plan: AppPlan = { app, vercelProject, stage, set: [], remove: [], unchanged: [], foreign: [] };
      for (const [name, marker] of markers) (remoteByKey.has(name) && written(name) === marker ? plan.unchanged : plan.set).push(name);
      for (const entry of remote) {
        if (markers.has(entry.key)) continue;
        (written(entry.key) === undefined ? plan.foreign : plan.remove).push(entry.key);
      }
      for (const list of [plan.set, plan.remove, plan.unchanged, plan.foreign]) list.sort();
      plans.push(plan);
      if (!values || (!plan.set.length && !plan.remove.length)) continue;

      for (let index = 0; index < plan.set.length; index += BATCH) {
        const names = plan.set.slice(index, index + BATCH);
        const body = names.map((name) => {
          const entry = values.get(name);
          // A plain value is configuration and NEXT_PUBLIC_ ends up in the browser anyway; everything else is write-only at Vercel.
          return { key: name, value: entry?.value ?? "", type: entry?.plain || name.startsWith("NEXT_PUBLIC_") ? "plain" : "sensitive", target: [scope.target], ...(scope.gitBranch ? { gitBranch: scope.gitBranch } : {}) };
        });
        const answer = await vercel<{ failed?: { error?: { key?: string; code?: string } }[] }>(access, `/v10/projects/${encodeURIComponent(vercelProject)}/env?upsert=true`, { method: "POST", body });
        const failed = new Set((answer.failed ?? []).map((entry) => entry.error?.key).filter((key): key is string => Boolean(key)));
        const done = names.filter((name) => !failed.has(name));
        if (done.length) {
          await env.DB.batch(
            done.map((name) =>
              env.DB.prepare(
                `INSERT INTO variable_sync_state (tenant_id, project_id, app, stage, name, marker) VALUES (?, ?, ?, ?, ?, ?)
                 ON CONFLICT (tenant_id, project_id, app, stage, name) DO UPDATE SET marker = excluded.marker, synced_at = unixepoch()`,
              ).bind(tenantId, projectId, app, stage, name, markers.get(name) ?? ""),
            ),
          );
        }
        if (failed.size || (answer.failed?.length ?? 0) > 0) throw new VaultError(`Vercel hat ${answer.failed?.length ?? failed.size} Variablen von ${vercelProject} (${stage}) nicht angenommen: ${[...failed].sort().join(", ") || "ohne Namen"}.`, 502);
      }
      for (const name of plan.remove) {
        const id = remoteByKey.get(name)?.id;
        if (id) await vercel(access, `/v9/projects/${encodeURIComponent(vercelProject)}/env/${encodeURIComponent(id)}`, { method: "DELETE" });
        await env.DB.prepare("DELETE FROM variable_sync_state WHERE tenant_id = ? AND project_id = ? AND app = ? AND stage = ? AND name = ?").bind(tenantId, projectId, app, stage, name).run();
      }
      await recordAudit(env, tenantId, { kind: "project", id: projectId }, { action: "sync", stage, actor, detail: `Vercel ${vercelProject}: ${plan.set.length} gesetzt, ${plan.remove.length} entfernt` });
    }
  }
  return { applied: options.apply, plans };
}

/** Whether a stage changed in the vault since it was last passed on, without talking to Vercel or opening a value. */
async function pending(env: Env, tenantId: string, projectId: string, stages: readonly Target[]): Promise<boolean> {
  const apps = await vercelApps(env, tenantId, projectId);
  if (!apps.length) return false;
  const state = await stateOf(env, tenantId, projectId);
  for (const stage of stages) {
    const markers = await markersOf(env, tenantId, projectId, stage);
    for (const name of NEVER_PASSED_ON) markers.delete(name);
    for (const { app } of apps) {
      for (const [name, marker] of markers) if (state.get(`${app}\n${stage}\n${name}`) !== marker) return true;
      for (const key of state.keys()) {
        const [stateApp, stateStage, name] = key.split("\n");
        if (stateApp === app && stateStage === stage && name && !markers.has(name)) return true;
      }
    }
  }
  return false;
}

/**
 * The clock's part: every project set to automatic whose vault changed since the last time is passed on. Returns how
 * many projects were written. A project that fails does not cost the others their turn; the failure names projects only.
 */
export async function syncChanged(env: Env): Promise<number> {
  if (!keyStoreConfigured(env)) return 0;
  const { results } = await env.DB.prepare("SELECT tenant_id, project_id, stages FROM variable_sync_settings WHERE auto = 1 ORDER BY tenant_id, project_id").all<{ tenant_id: string; project_id: string; stages: string }>();
  const failed: string[] = [];
  let written = 0;
  for (const row of results) {
    const stages = parseStages(row.stages);
    try {
      if (!stages.length || !(await pending(env, row.tenant_id, row.project_id, stages))) continue;
      const result = await syncProject(env, row.tenant_id, row.project_id, "schedule", { stages, apply: true });
      if (result.blocked) failed.push(row.project_id);
      else written += 1;
    } catch {
      failed.push(row.project_id);
    }
  }
  if (failed.length) throw new Error(`Abgleich zu Vercel fehlgeschlagen für: ${failed.join(", ")}`);
  return written;
}
