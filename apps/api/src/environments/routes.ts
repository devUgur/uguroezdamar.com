import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { inChunks, placeholdersFor } from "../platform/limits.ts";
import { taskKey } from "../trace/keys.ts";
import { type EnvironmentProfile, PLATFORM_PROFILE } from "./profile.ts";
import { MANIFEST_PATH, PLATFORM_SCHEMA } from "./manifest.ts";
import { storedProfile } from "./profile.ts";
import { previewsOfTask } from "./task-previews.ts";

/**
 * The environments over HTTP (ADR 0063, E1). Read routes for every caller of the tenant; nothing here changes what is
 * deployed, that happens in the project's repository.
 *
 * GET /api/projects/:id/environments   apps × environments with their newest deployment and the tickets it brought
 * GET /api/environments                per project the first app's production and dev, and how many previews are open
 * GET /api/tasks/:id/environments      where a ticket's work runs: per app since when on dev and in production (R8),
 *                                      and the previews of its open pull requests
 * GET /schemas/platform.json           the manifest's JSON Schema, public, for editors
 */

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export function platformSchema(): Response {
  return new Response(JSON.stringify(PLATFORM_SCHEMA, null, 2), {
    headers: { "content-type": "application/schema+json; charset=utf-8", "cache-control": "public, max-age=3600", "access-control-allow-origin": "*" },
  });
}

/** Previews whose pull request closed, or without one and untouched this long, are gone from the view. */
const PREVIEW_DAYS = 14;
const STAGE_ORDER: Record<string, number> = { production: 0, dev: 1, preview: 2 };

interface AppRow {
  app: string;
  path: string | null;
  kind: string | null;
  target: string | null;
  production_url: string | null;
  dev_url: string | null;
  preview: number;
  health: string | null;
  source: "manifest" | "observed";
}

interface EnvironmentRow {
  app: string;
  slot: string;
  stage: "production" | "dev" | "preview";
  environment: string;
  url: string | null;
  ref: string | null;
  pull_number: number | null;
  state: string;
  deployment_id: number | null;
  sha: string | null;
  updated_at: number;
  pull_title: string | null;
  pull_state: string | null;
  pull_url: string | null;
  d_state: string | null;
  d_url: string | null;
  d_log: string | null;
  d_creator: string | null;
  d_created: number | null;
}

/** The wanted URL of a stage from the manifest, else the newest deployment's own. */
const urlOf = (app: AppRow | undefined, row: Pick<EnvironmentRow, "stage" | "url">) =>
  (row.stage === "production" ? app?.production_url : row.stage === "dev" ? app?.dev_url : null) ?? row.url;

/** Tickets linked to these deployments (R8), per deployment id. */
async function ticketsOf(env: Env, tenantId: string, projectId: string, ids: number[]): Promise<Map<string, { id: string; key: string | null; title: string }[]>> {
  const byDeployment = new Map<string, { id: string; key: string | null; title: string }[]>();
  for (const part of inChunks(ids.map(String))) {
    const { results } = await env.DB.prepare(
      `SELECT w.ref, t.id, t.title, t.number, p.key FROM work_links w
         JOIN tasks t ON t.tenant_id = w.tenant_id AND t.id = w.task_id
         LEFT JOIN projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id
        WHERE w.tenant_id = ? AND w.project_id = ? AND w.kind = 'deployment' AND w.ref IN (${placeholdersFor(part)})
        ORDER BY t.number DESC`,
    ).bind(tenantId, projectId, ...part).all<{ ref: string; id: string; title: string; number: number | null; key: string | null }>();
    for (const row of results) byDeployment.set(row.ref, [...(byDeployment.get(row.ref) ?? []), { id: row.id, key: taskKey(row.key, row.number === null ? null : Number(row.number)), title: row.title }]);
  }
  return byDeployment;
}

async function projectEnvironments(env: Env, tenantId: string, projectId: string): Promise<Response> {
  const project = await env.DB.prepare("SELECT repo FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(tenantId, projectId).first<{ repo: string | null }>();
  if (!project) return json({ error: "Projekt nicht gefunden" }, 404);
  const since = Math.floor(Date.now() / 1000) - PREVIEW_DAYS * 86_400;
  const [manifest, apps, environments] = await Promise.all([
    env.DB.prepare("SELECT state, ref, error, read_at, project_key, environment FROM project_manifests WHERE tenant_id = ? AND project_id = ?").bind(tenantId, projectId)
      .first<{ state: string; ref: string; error: string | null; read_at: number; project_key: string | null; environment: string | null }>(),
    env.DB.prepare("SELECT app, path, kind, target, production_url, dev_url, preview, health, source FROM project_apps WHERE tenant_id = ? AND project_id = ? ORDER BY position, app")
      .bind(tenantId, projectId).all<AppRow>(),
    env.DB.prepare(
      `SELECT e.app, e.slot, e.stage, e.environment, e.url, e.ref, e.pull_number, e.state, e.deployment_id, e.sha, e.updated_at,
              pr.title AS pull_title, pr.state AS pull_state, pr.url AS pull_url,
              d.state AS d_state, d.url AS d_url, d.log_url AS d_log, d.creator_login AS d_creator, d.created_at AS d_created
         FROM environments e
         LEFT JOIN pull_requests pr ON pr.tenant_id = e.tenant_id AND pr.project_id = e.project_id AND pr.number = e.pull_number
         LEFT JOIN deployments d ON d.tenant_id = e.tenant_id AND d.project_id = e.project_id AND d.id = e.deployment_id
        WHERE e.tenant_id = ? AND e.project_id = ?
          AND (e.stage <> 'preview' OR (pr.state = 'open') OR (pr.state IS NULL AND e.updated_at > ?))
        ORDER BY e.app, e.pull_number DESC`,
    ).bind(tenantId, projectId, since).all<EnvironmentRow>(),
  ]);
  const tickets = await ticketsOf(env, tenantId, projectId, environments.results.flatMap((row) => (row.deployment_id === null ? [] : [Number(row.deployment_id)])));
  const appRows = new Map(apps.results.map((row) => [row.app, row]));
  return json({
    repo: project.repo,
    manifest: manifest
      ? { path: MANIFEST_PATH, state: manifest.state, ref: manifest.ref, error: manifest.error, readAt: manifest.read_at, projectKey: manifest.project_key }
      : { path: MANIFEST_PATH, state: "unread", ref: null, error: null, readAt: null, projectKey: null },
    // What the project runs as (ADR 0074): its own declaration, or the platform's way where it declares none.
    environment: { declared: Boolean(manifest?.environment), profile: storedProfile(manifest?.environment ?? null) },
    apps: apps.results.map((app) => ({
      id: app.app,
      kind: app.kind,
      target: app.target,
      path: app.path,
      health: app.health,
      preview: Boolean(app.preview),
      source: app.source,
      environments: environments.results
        .filter((row) => row.app === app.app)
        .sort((a, b) => (STAGE_ORDER[a.stage] ?? 3) - (STAGE_ORDER[b.stage] ?? 3) || (b.pull_number ?? 0) - (a.pull_number ?? 0))
        .map((row) => ({
          slot: row.slot,
          stage: row.stage,
          environment: row.environment,
          url: urlOf(appRows.get(row.app), row),
          state: row.state,
          sha: row.sha,
          ref: row.ref,
          updatedAt: row.updated_at,
          pull: row.pull_number === null ? null : { number: Number(row.pull_number), title: row.pull_title, state: row.pull_state, url: row.pull_url },
          deployment: row.deployment_id === null ? null : { id: Number(row.deployment_id), state: row.d_state, url: row.d_url, logUrl: row.d_log, creator: row.d_creator, createdAt: row.d_created },
          tickets: (tickets.get(String(row.deployment_id)) ?? []).slice(0, 10),
        })),
    })),
  });
}

/** For lists and cards: the first app's production and dev, and the open previews of all apps. */
async function environmentOverview(env: Env, tenantId: string): Promise<Response> {
  const since = Math.floor(Date.now() / 1000) - PREVIEW_DAYS * 86_400;
  const [apps, environments] = await Promise.all([
    env.DB.prepare("SELECT project_id, app, production_url, dev_url FROM project_apps WHERE tenant_id = ? ORDER BY project_id, position, app")
      .bind(tenantId).all<{ project_id: string; app: string; production_url: string | null; dev_url: string | null }>(),
    env.DB.prepare(
      `SELECT e.project_id, e.app, e.stage, e.url, e.state, e.sha, e.updated_at FROM environments e
         LEFT JOIN pull_requests pr ON pr.tenant_id = e.tenant_id AND pr.project_id = e.project_id AND pr.number = e.pull_number
        WHERE e.tenant_id = ? AND (e.stage <> 'preview' OR pr.state = 'open' OR (pr.state IS NULL AND e.updated_at > ?))`,
    ).bind(tenantId, since).all<{ project_id: string; app: string; stage: string; url: string | null; state: string; sha: string | null; updated_at: number }>(),
  ]);
  const projects = new Map<string, { projectId: string; app: string; apps: number; production: unknown; dev: unknown; previews: number }>();
  for (const app of apps.results) {
    const entry = projects.get(app.project_id);
    if (entry) {
      entry.apps += 1;
      continue;
    }
    const cell = (stage: "production" | "dev") => {
      const row = environments.results.find((candidate) => candidate.project_id === app.project_id && candidate.app === app.app && candidate.stage === stage);
      const url = (stage === "production" ? app.production_url : app.dev_url) ?? row?.url ?? null;
      return url || row ? { url, state: row?.state ?? null, sha: row?.sha ?? null, updatedAt: row?.updated_at ?? null } : null;
    };
    projects.set(app.project_id, { projectId: app.project_id, app: app.app, apps: 1, production: cell("production"), dev: cell("dev"), previews: 0 });
  }
  for (const row of environments.results) {
    const entry = projects.get(row.project_id);
    if (entry && row.stage === "preview" && row.state !== "inactive") entry.previews += 1;
  }
  return json({ projects: [...projects.values()] });
}

/**
 * R8 at the ticket: per app of every project it was deployed in, since when on dev and in production and where that
 * runs now; and the previews of its open pull requests, each saying whether it shows the pull request's newest commit.
 */
async function taskEnvironments(env: Env, tenantId: string, taskId: string): Promise<Response> {
  const task = await env.DB.prepare("SELECT project_id FROM tasks WHERE tenant_id = ? AND id = ?").bind(tenantId, taskId).first<{ project_id: string | null }>();
  if (!task) return json({ error: "Aufgabe nicht gefunden" }, 404);
  const [deployed, previews] = await Promise.all([
    env.DB.prepare(
      `SELECT d.project_id, d.app, d.stage, MIN(d.created_at) AS since, MAX(d.id) AS last_id
         FROM work_links w
         JOIN deployments d ON d.tenant_id = w.tenant_id AND d.project_id = w.project_id AND CAST(d.id AS TEXT) = w.ref
        WHERE w.tenant_id = ? AND w.task_id = ? AND w.kind = 'deployment' AND d.stage IN ('dev', 'production') AND d.app IS NOT NULL
        GROUP BY d.project_id, d.app, d.stage`,
    ).bind(tenantId, taskId).all<{ project_id: string; app: string; stage: "dev" | "production"; since: number; last_id: number }>(),
    previewsOfTask(env, tenantId, taskId),
  ]);
  const results = deployed.results;
  const lastIds = results.map((row) => Number(row.last_id));
  const shas = new Map<number, string>();
  for (const part of inChunks(lastIds)) {
    const found = await env.DB.prepare(`SELECT id, sha FROM deployments WHERE tenant_id = ? AND id IN (${placeholdersFor(part)})`).bind(tenantId, ...part).all<{ id: number; sha: string }>();
    for (const row of found.results) shas.set(Number(row.id), row.sha);
  }
  // Every app of the projects concerned, so "production –" shows where the work is not yet.
  const projects = [...new Set([...results.map((row) => row.project_id), ...previews.map((preview) => preview.projectId), ...(task.project_id ? [task.project_id] : [])])];
  const [apps, slots] = projects.length
    ? await Promise.all([
        env.DB.prepare(`SELECT project_id, app, production_url, dev_url FROM project_apps WHERE tenant_id = ? AND project_id IN (${placeholdersFor(projects)}) ORDER BY project_id, position, app`)
          .bind(tenantId, ...projects).all<{ project_id: string; app: string; production_url: string | null; dev_url: string | null }>().then((answer) => answer.results),
        env.DB.prepare(`SELECT project_id, app, stage, url, state FROM environments WHERE tenant_id = ? AND project_id IN (${placeholdersFor(projects)}) AND stage IN ('dev', 'production')`)
          .bind(tenantId, ...projects).all<{ project_id: string; app: string; stage: string; url: string | null; state: string }>().then((answer) => answer.results),
      ])
    : [[], []];
  const cell = (app: (typeof apps)[number], stage: "dev" | "production") => {
    const row = results.find((entry) => entry.project_id === app.project_id && entry.app === app.app && entry.stage === stage);
    if (!row) return null;
    // Where that stage runs now: it holds the ticket's work, since dev and production only move forward from it.
    const now = slots.find((entry) => entry.project_id === app.project_id && entry.app === app.app && entry.stage === stage);
    const url = (stage === "production" ? app.production_url : app.dev_url) ?? now?.url ?? null;
    return { since: Number(row.since), sha: shas.get(Number(row.last_id)) ?? null, url, state: now?.state ?? null };
  };
  return json({
    apps: apps.map((app) => ({ projectId: app.project_id, app: app.app, dev: cell(app, "dev"), production: cell(app, "production") })),
    previews,
  });
}

export async function handleEnvironments(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (request.method !== "GET") return null;
  if (path === "/api/environments") return environmentOverview(env, caller.tenantId);
  const project = path.match(/^\/api\/projects\/([a-z0-9-]{1,40})\/environments$/);
  if (project) return projectEnvironments(env, caller.tenantId, project[1] ?? "");
  const task = path.match(/^\/api\/tasks\/([A-Za-z0-9-]{1,64})\/environments$/);
  if (task) return taskEnvironments(env, caller.tenantId, task[1] ?? "");
  return null;
}
