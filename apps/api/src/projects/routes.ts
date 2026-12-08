import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { PROVIDERS_WRITE } from "../models/routes.ts";
import { ensureProjectKeys } from "../trace/keys.ts";
import { effectivePlacement, effectivePolicy } from "./policy.ts";
import { goalProgress } from "./progress.ts";
import { attachRepository, detachRepository, isRepositoryRole, projectRepositories, ProjectError, REPOSITORY_ROLES, setRepositoryRole, type ProjectRepository } from "./repositories.ts";

/** One project and its repositories (ADR 0064): GET /api/projects/:id, its name and summary, and /repositories. */

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function bodyOf(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const PROJECT_COLUMNS =
  "id, key, name, summary, repo, domain, status, visibility, model_policy, coder, placement, profile, stage, versioning, default_branch AS defaultBranch, write_mode AS writeMode, rank";

type ProjectRow = Record<string, unknown> & { id: string; visibility: string; model_policy: string | null; placement: string | null };

function shape({ model_policy, placement, ...row }: ProjectRow, repositories: ProjectRepository[]) {
  return {
    ...row,
    placement: effectivePlacement(placement),
    modelPolicy: effectivePolicy({ visibility: row.visibility, model_policy }),
    modelPolicyExplicit: model_policy !== null,
    repositories,
  };
}

/** Every active project of the tenant with its repositories, primary first. */
export async function listProjects(env: Env, tenantId: string) {
  // ADR 0062, N1: a project without a key gets one from its name before anyone sees it.
  await ensureProjectKeys(env, tenantId);
  const { results } = await env.DB.prepare(`SELECT ${PROJECT_COLUMNS} FROM projects WHERE tenant_id = ? AND status = 'active' ORDER BY name`)
    .bind(tenantId)
    .all<ProjectRow>();
  const repositories = await projectRepositories(env, tenantId);
  return results.map((row) => shape(row, repositories.get(row.id) ?? []));
}

async function oneProject(env: Env, tenantId: string, id: string) {
  const row = await env.DB.prepare(`SELECT ${PROJECT_COLUMNS} FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'`).bind(tenantId, id).first<ProjectRow>();
  if (!row) return null;
  const repositories = await projectRepositories(env, tenantId, id);
  return shape(row, repositories.get(id) ?? []);
}

function failure(error: unknown): Response {
  if (error instanceof ProjectError) return json({ error: error.message }, error.status);
  throw error;
}

const PROJECT_PATH = /^\/api\/projects\/([a-z0-9-]{1,40})$/;
const REPOSITORIES_PATH = /^\/api\/projects\/([a-z0-9-]{1,40})\/repositories$/;
const REPOSITORY_PATH = /^\/api\/projects\/([a-z0-9-]{1,40})\/repositories\/([A-Za-z0-9-]{1,60})$/;

function roleOf(value: unknown): { role: ProjectRepository["role"] } | { error: string } {
  if (value === undefined || value === null || value === "") return { role: null };
  return isRepositoryRole(value) ? { role: value } : { error: `role: ${REPOSITORY_ROLES.join(" | ")} | null` };
}

/**
 * Name and summary of a project. Answers only a PATCH that carries one of them; the other fields of PATCH
 * /api/projects/:id (data policy, coder, placement, profile) stay with index.ts.
 */
async function patchAbout(request: Request, env: Env, caller: Caller, id: string): Promise<Response | null> {
  const input = await bodyOf(request.clone());
  if (!input || (!("name" in input) && !("summary" in input))) return null;
  if (!caller.scopes.includes(PROVIDERS_WRITE)) return json({ error: "Nur der Owner darf ein Projekt umbenennen oder beschreiben." }, 403);
  const changes: { name?: string; summary?: string | null } = {};
  if ("name" in input) {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (name.length < 2 || name.length > 80) return json({ error: "Der Name braucht 2 bis 80 Zeichen." }, 400);
    changes.name = name;
  }
  if ("summary" in input) {
    if (input.summary !== null && typeof input.summary !== "string") return json({ error: "summary: Text oder null" }, 400);
    const summary = typeof input.summary === "string" ? input.summary.trim() : "";
    if (summary.length > 500) return json({ error: "Die Kurzbeschreibung darf höchstens 500 Zeichen haben." }, 400);
    changes.summary = summary || null;
  }
  const sets = Object.keys(changes).map((column) => `${column} = ?`);
  const result = await env.DB.prepare(`UPDATE projects SET ${sets.join(", ")} WHERE tenant_id = ? AND id = ? AND status = 'active'`)
    .bind(...Object.values(changes), caller.tenantId, id)
    .run();
  if (!result.meta.changes) return json({ error: "Projekt nicht gefunden" }, 404);
  await emit(env, { tenantId: caller.tenantId, projectId: id, type: "project_changed", data: { fields: Object.keys(changes), by: caller.actor } });
  return json({ ok: true });
}

export async function handleProjects(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  const method = request.method;
  if (path === "/api/projects" && method === "GET") return json(await listProjects(env, caller.tenantId));
  // The owner's order of the projects (PL7, SD7): the listed ones get 1, 2, 3 …, every other loses its rank.
  if (path === "/api/projects/ranking" && method === "PUT") {
    if (!caller.scopes.includes(PROVIDERS_WRITE)) return json({ error: "Nur der Owner legt die Rangfolge fest." }, 403);
    const order = (await bodyOf(request))?.order;
    if (!Array.isArray(order) || order.length > 50 || !order.every((id) => typeof id === "string" && /^[a-z0-9-]{1,40}$/.test(id))) return json({ error: "order: Liste von Projekt-IDs" }, 400);
    const unique = [...new Set(order as string[])];
    await env.DB.batch([
      env.DB.prepare("UPDATE projects SET rank = NULL WHERE tenant_id = ?").bind(caller.tenantId),
      ...unique.map((id, index) => env.DB.prepare("UPDATE projects SET rank = ? WHERE tenant_id = ? AND id = ?").bind(index + 1, caller.tenantId, id)),
    ]);
    await emit(env, { tenantId: caller.tenantId, type: "project_changed", data: { fields: ["rank"], order: unique, by: caller.actor } });
    return json({ ok: true, order: unique });
  }
  // Progress against the goal (PL7, D5): criteria met per milestone; null without an approved goal.
  const progress = path.match(/^\/api\/projects\/([a-z0-9-]{1,40})\/progress$/);
  if (progress && method === "GET") return json(await goalProgress(env, caller.tenantId, progress[1] ?? ""));

  const project = path.match(PROJECT_PATH);
  if (project && method === "GET") {
    const found = await oneProject(env, caller.tenantId, project[1] ?? "");
    return found ? json(found) : json({ error: "Projekt nicht gefunden" }, 404);
  }
  if (project && method === "PATCH") return patchAbout(request, env, caller, project[1] ?? "");

  const repositories = path.match(REPOSITORIES_PATH);
  if (repositories && method === "GET") {
    const id = repositories[1] ?? "";
    const found = await oneProject(env, caller.tenantId, id);
    return found ? json(found.repositories) : json({ error: "Projekt nicht gefunden" }, 404);
  }
  if (repositories && method === "POST") {
    if (!caller.scopes.includes(PROVIDERS_WRITE)) return json({ error: "Nur der Owner darf Repositories zuordnen." }, 403);
    const id = repositories[1] ?? "";
    const input = await bodyOf(request);
    const role = roleOf(input?.role);
    if ("error" in role) return json({ error: role.error }, 400);
    try {
      const result = await attachRepository(env, caller.tenantId, id, { repo: String(input?.repo ?? ""), role: role.role, actor: caller.actor });
      if (result.created) {
        await emit(env, { tenantId: caller.tenantId, projectId: id, type: "project_repositories_changed", data: { attached: String(input?.repo ?? ""), primary: result.primary, by: caller.actor } });
      }
      return json(result, result.created ? 201 : 200);
    } catch (error) {
      return failure(error);
    }
  }

  const repository = path.match(REPOSITORY_PATH);
  if (repository && (method === "PATCH" || method === "DELETE")) {
    if (!caller.scopes.includes(PROVIDERS_WRITE)) return json({ error: "Nur der Owner darf Repositories ändern." }, 403);
    const [, id = "", repositoryId = ""] = repository;
    if (method === "PATCH") {
      const role = roleOf((await bodyOf(request))?.role);
      if ("error" in role) return json({ error: role.error }, 400);
      if (!(await setRepositoryRole(env, caller.tenantId, id, repositoryId, role.role))) return json({ error: "Repository nicht gefunden" }, 404);
      await emit(env, { tenantId: caller.tenantId, projectId: id, type: "project_repositories_changed", data: { repository: repositoryId, role: role.role, by: caller.actor } });
      return json({ ok: true });
    }
    try {
      const { repo } = await detachRepository(env, caller.tenantId, id, repositoryId);
      await emit(env, { tenantId: caller.tenantId, projectId: id, type: "project_repositories_changed", data: { detached: repo, by: caller.actor } });
      return json({ ok: true });
    } catch (error) {
      return failure(error);
    }
  }
  return null;
}
