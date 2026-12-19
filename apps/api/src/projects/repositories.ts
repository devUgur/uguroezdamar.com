import { ensureProjectKeys } from "../trace/keys.ts";
import type { Env } from "../env.ts";
import { appConfigured, GithubAccessError, installations } from "../github/app.ts";
import { githubToken, personalToken } from "../github/credentials.ts";
import { allowedOwnersFor } from "../github/tenants.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { startGuided } from "../work/start-guided.ts";

const API = "https://api.github.com";
const REPO_NAME = /^[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}$/;

export class ProjectError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

interface GithubRepo {
  full_name: string;
  name: string;
  owner: { login: string };
  private: boolean;
  default_branch: string;
  archived: boolean;
  fork: boolean;
  description: string | null;
  pushed_at: string | null;
}

interface Call {
  /** The tenant the call is for: only the owner may use the personal token. */
  tenantId: string;
  /** Account whose repositories the call touches; selects the GitHub App installation. */
  owner?: string;
  /** User-level endpoint: only the personal token can call it, an app installation cannot. */
  personal?: boolean;
  /** Runs before every GitHub request, to count it against a subrequest budget. */
  beforeFetch?: () => void;
  /** JSON body of a POST. */
  post?: unknown;
}

async function github<T>(env: Env, path: string, call: Call): Promise<T> {
  let token: string;
  try {
    token = call.personal || !call.owner ? personalToken(env, call.tenantId) : await githubToken(env, call.tenantId, call.owner, call.beforeFetch);
  } catch (error) {
    if (error instanceof GithubAccessError) throw new ProjectError(error.message, error.status);
    throw error;
  }
  call.beforeFetch?.();
  const write = call.post !== undefined;
  const response = await fetch(`${API}${path}`, {
    method: write ? "POST" : "GET",
    body: write ? JSON.stringify(call.post) : undefined,
    headers: {
      ...(write ? { "content-type": "application/json" } : {}),
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "user-agent": "uguroezdamar-api",
      "x-github-api-version": "2022-11-28",
    },
  });
  if (response.status === 401) throw new ProjectError("GitHub lehnt den Zugang ab (Token abgelaufen oder ungültig).", 502);
  if (write && (response.status === 403 || response.status === 404)) {
    throw new ProjectError("GitHub erlaubt dem Token diese Aktion nicht (zum Anlegen braucht er Administration: Read and write).", 403);
  }
  if (write && response.status === 422) throw new ProjectError("GitHub lehnt den Namen ab (oft: gibt es schon).", 409);
  if (response.status === 404) throw new ProjectError("Repository nicht gefunden oder für den Zugang nicht freigegeben.", 404);
  if (!response.ok) throw new ProjectError(`GitHub antwortet mit ${response.status}.`, 502);
  return (await response.json()) as T;
}

async function ownerAllowed(env: Env, tenantId: string, owner: string): Promise<boolean> {
  return (await allowedOwnersFor(env, tenantId)).includes(owner.toLowerCase());
}

/**
 * Repositories GitHub shows to the app installations and to the personal token, restricted to the allowed
 * owners, with the project each one is registered as. `beforeFetch` runs before every GitHub call, so callers
 * inside an agent run can count it against their subrequest budget.
 */
export async function listRepositories(env: Env, tenantId: string, beforeFetch?: () => void) {
  const allowed = await allowedOwnersFor(env, tenantId);
  const found = new Map<string, GithubRepo>();
  const add = (batch: GithubRepo[]) => batch.forEach((repo) => found.has(repo.full_name.toLowerCase()) || found.set(repo.full_name.toLowerCase(), repo));
  if (!appConfigured(env) && !(tenantId === OWNER_TENANT && env.AGENT_GITHUB_TOKEN)) personalToken(env, tenantId);
  try {
    if (appConfigured(env)) {
      for (const installation of await installations(env, beforeFetch)) {
        if (!allowed.includes(installation.account.toLowerCase())) continue;
        for (let page = 1; page <= 4; page += 1) {
          const batch = await github<{ repositories: GithubRepo[] }>(env, `/installation/repositories?per_page=100&page=${page}`, {
            tenantId,
            owner: installation.account,
            beforeFetch,
          });
          add(batch.repositories);
          if (batch.repositories.length < 100) break;
        }
      }
    }
  } catch (error) {
    if (error instanceof GithubAccessError) throw new ProjectError(error.message, error.status);
    throw error;
  }
  if (tenantId === OWNER_TENANT && env.AGENT_GITHUB_TOKEN) {
    for (let page = 1; page <= 4; page += 1) {
      const batch = await github<GithubRepo[]>(env, `/user/repos?affiliation=owner&sort=pushed&per_page=100&page=${page}`, { tenantId, personal: true, beforeFetch });
      add(batch);
      if (batch.length < 100) break;
    }
  }
  const repos = [...found.values()];
  const { results } = await env.DB.prepare("SELECT id, repo FROM projects WHERE tenant_id = ? AND repo IS NOT NULL AND status = 'active'")
    .bind(tenantId)
    .all<{ id: string; repo: string }>();
  const registered = new Map(results.map((row) => [row.repo.toLowerCase(), row.id]));
  // Repositories attached to a project besides its primary one (ADR 0064) count as taken, too.
  const attached = await env.DB.prepare("SELECT project_id, repo FROM project_repositories WHERE tenant_id = ? AND status = 'active'")
    .bind(tenantId)
    .all<{ project_id: string; repo: string }>();
  for (const row of attached.results ?? []) if (!registered.has(row.repo.toLowerCase())) registered.set(row.repo.toLowerCase(), row.project_id);
  return repos
    .filter((repo) => allowed.includes(repo.owner.login.toLowerCase()))
    .map((repo) => ({
      fullName: repo.full_name,
      name: repo.name,
      owner: repo.owner.login,
      private: repo.private,
      defaultBranch: repo.default_branch,
      archived: repo.archived,
      fork: repo.fork,
      description: repo.description,
      pushedAt: repo.pushed_at,
      projectId: registered.get(repo.full_name.toLowerCase()) ?? null,
    }));
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "project";
}

/** Makes a repository a project. Checks owner, access and archive state against GitHub, never trusting the client. */
export async function registerProject(env: Env, tenantId: string, fullName: string): Promise<{ id: string; created: boolean }> {
  if (!REPO_NAME.test(fullName)) throw new ProjectError("Repository im Format owner/name angeben.", 400);
  const owner = fullName.split("/")[0] ?? "";
  if (!(await ownerAllowed(env, tenantId, owner))) throw new ProjectError(`Der Besitzer „${owner}“ ist nicht freigegeben.`, 403);

  const repo = await github<GithubRepo>(env, `/repos/${fullName}`, { tenantId, owner });
  if (repo.archived) throw new ProjectError("Das Repository ist archiviert; dort kann nicht geschrieben werden.", 409);

  const visibility = repo.private ? "private" : "public";
  const existing = await env.DB.prepare("SELECT id FROM projects WHERE tenant_id = ? AND lower(repo) = lower(?)")
    .bind(tenantId, repo.full_name)
    .first<{ id: string }>();
  // Already attached to another project as a further repository (ADR 0064): that project is where it lives.
  const owning = await attachedTo(env, tenantId, repo.full_name);
  if (owning && owning !== existing?.id) return { id: owning, created: false };
  if (existing) {
    await env.DB.prepare("/* tenant:parent */ UPDATE projects SET status = 'active', visibility = ?, default_branch = ? WHERE id = ?")
      .bind(visibility, repo.default_branch, existing.id)
      .run();
    await recordPrimary(env, tenantId, existing.id, repo, null);
    return { id: existing.id, created: false };
  }

  const base = slug(repo.name);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const id = attempt === 0 ? base : `${base}-${attempt + 1}`;
    // Project ids are unique across all tenants (they are the primary key), so this lookup is deliberately not scoped.
    const taken = await env.DB.prepare("/* tenant:platform */ SELECT 1 FROM projects WHERE id = ?").bind(id).first();
    if (taken) continue;
    await env.DB.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, visibility, default_branch, write_mode) VALUES (?, ?, ?, ?, 'active', ?, ?, 'pr-only')")
      .bind(id, tenantId, repo.name, repo.full_name, visibility, repo.default_branch)
      .run();
    await recordPrimary(env, tenantId, id, repo, null);
    // Its key (ADR 0062) from the name at once, so the first ticket already reads KEY-1.
    await ensureProjectKeys(env, tenantId);
    await startGuided(env, tenantId, id);
    return { id, created: true };
  }
  throw new ProjectError("Kein freier Projektname gefunden.", 409);
}

const NEW_REPO_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/**
 * Creates a repository on the token's own account (never an organization) and registers it as a project.
 * Private unless asked otherwise; the first commit (README) gives it a default branch.
 */
export async function createRepository(
  env: Env,
  tenantId: string,
  input: { name: string; description?: string; private?: boolean },
): Promise<{ fullName: string; private: boolean; projectId: string }> {
  if (!NEW_REPO_NAME.test(input.name) || input.name.endsWith(".git")) {
    throw new ProjectError("Ungültiger Repository-Name (Buchstaben, Ziffern, Punkt, Bindestrich, Unterstrich).", 400);
  }
  if (tenantId !== OWNER_TENANT) throw new ProjectError("Repositories lassen sich nur auf dem Konto des Owners anlegen.", 403);
  const me = await github<{ login: string }>(env, "/user", { tenantId, personal: true });
  if (!(await ownerAllowed(env, tenantId, me.login))) throw new ProjectError(`Das Konto „${me.login}“ ist nicht freigegeben.`, 403);
  const created = await github<GithubRepo>(env, "/user/repos", {
    tenantId,
    personal: true,
    post: { name: input.name, description: input.description?.slice(0, 300), private: input.private !== false, auto_init: true },
  });
  const { id } = await registerProject(env, tenantId, created.full_name);
  return { fullName: created.full_name, private: created.private, projectId: id };
}

/** Takes a project out of use. Rows stay for the history of threads and tasks; this repository's project cannot be removed. */
export async function unregisterProject(env: Env, tenantId: string, id: string): Promise<boolean> {
  if (tenantId === OWNER_TENANT && id === "uguroezdamar") throw new ProjectError("Das Hauptprojekt lässt sich nicht entfernen.", 409);
  const result = await env.DB.prepare("UPDATE projects SET status = 'archived' WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(tenantId, id).run();
  if (!result.meta.changes) return false;
  // Its repositories are free again for another project.
  await env.DB.prepare("UPDATE project_repositories SET status = 'archived' WHERE tenant_id = ? AND project_id = ? AND status = 'active'").bind(tenantId, id).run();
  return true;
}

/** What a repository is for within its project (ADR 0064). */
export const REPOSITORY_ROLES = ["web", "api", "mobile", "infra", "docs", "library", "other"] as const;
export type RepositoryRole = (typeof REPOSITORY_ROLES)[number];

export function isRepositoryRole(value: unknown): value is RepositoryRole {
  return typeof value === "string" && (REPOSITORY_ROLES as readonly string[]).includes(value);
}

/** The project a repository is attached to, if any. */
async function attachedTo(env: Env, tenantId: string, fullName: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT project_id FROM project_repositories WHERE tenant_id = ? AND lower(repo) = lower(?) AND status = 'active'")
    .bind(tenantId, fullName)
    .first<{ project_id?: string }>();
  return row?.project_id ?? null;
}

/**
 * Keeps the primary row of a project in step with projects.repo (ADR 0064, point 3): reactivated or created with the
 * repository's current visibility and branch.
 */
async function recordPrimary(env: Env, tenantId: string, projectId: string, repo: GithubRepo, actor: string | null): Promise<void> {
  const visibility = repo.private ? "private" : "public";
  const updated = await env.DB.prepare(
    "UPDATE project_repositories SET status = 'active', is_primary = 1, visibility = ?, default_branch = ? WHERE tenant_id = ? AND project_id = ? AND lower(repo) = lower(?)",
  )
    .bind(visibility, repo.default_branch, tenantId, projectId, repo.full_name)
    .run();
  if (updated.meta.changes) return;
  await env.DB.prepare(
    "INSERT INTO project_repositories (id, tenant_id, project_id, repo, is_primary, visibility, default_branch, created_by) VALUES (?, ?, ?, ?, 1, ?, ?, ?)",
  )
    .bind(crypto.randomUUID(), tenantId, projectId, repo.full_name, visibility, repo.default_branch, actor)
    .run();
}

export interface ProjectRepository {
  id: string;
  repo: string;
  role: RepositoryRole | null;
  primary: boolean;
  visibility: "private" | "public";
  defaultBranch: string;
  createdAt: number;
}

/** The active repositories of projects, primary first; all of the tenant's when no project is named. */
export async function projectRepositories(env: Env, tenantId: string, projectId?: string): Promise<Map<string, ProjectRepository[]>> {
  const { results } = await env.DB.prepare(
    `SELECT id, project_id, repo, role, is_primary, visibility, default_branch, created_at FROM project_repositories
      WHERE tenant_id = ? AND status = 'active'${projectId ? " AND project_id = ?" : ""} ORDER BY is_primary DESC, lower(repo)`,
  )
    .bind(...(projectId ? [tenantId, projectId] : [tenantId]))
    .all<{ id: string; project_id: string; repo: string; role: string | null; is_primary: number; visibility: string; default_branch: string; created_at: number }>();
  const byProject = new Map<string, ProjectRepository[]>();
  for (const row of results ?? []) {
    const list = byProject.get(row.project_id) ?? [];
    list.push({
      id: row.id,
      repo: row.repo,
      role: isRepositoryRole(row.role) ? row.role : null,
      primary: Boolean(row.is_primary),
      visibility: row.visibility === "public" ? "public" : "private",
      defaultBranch: row.default_branch,
      createdAt: Number(row.created_at),
    });
    byProject.set(row.project_id, list);
  }
  return byProject;
}

/**
 * Attaches a repository to a project (ADR 0064). Same checks as registering: allowed owner, reachable, not archived;
 * and it must not belong to another project. The project's first repository becomes its primary one, which is the
 * one agents write to. Any further one is shown and attached, but not writable for agents before P2.
 */
export async function attachRepository(
  env: Env,
  tenantId: string,
  projectId: string,
  input: { repo: string; role: RepositoryRole | null; actor: string },
): Promise<{ id: string; primary: boolean; created: boolean }> {
  const fullName = input.repo.trim();
  if (!REPO_NAME.test(fullName)) throw new ProjectError("Repository im Format owner/name angeben.", 400);
  const project = await env.DB.prepare("SELECT id, repo FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'")
    .bind(tenantId, projectId)
    .first<{ id: string; repo: string | null }>();
  if (!project) throw new ProjectError("Projekt nicht gefunden.", 404);
  const owner = fullName.split("/")[0] ?? "";
  if (!(await ownerAllowed(env, tenantId, owner))) throw new ProjectError(`Der Besitzer „${owner}“ ist nicht freigegeben.`, 403);
  const repo = await github<GithubRepo>(env, `/repos/${fullName}`, { tenantId, owner });
  if (repo.archived) throw new ProjectError("Das Repository ist archiviert.", 409);

  const elsewhere = await env.DB.prepare(
    `SELECT link.project_id AS projectId, project.name AS name FROM project_repositories link
       JOIN projects project ON project.id = link.project_id AND project.tenant_id = link.tenant_id
      WHERE link.tenant_id = ? AND lower(link.repo) = lower(?) AND link.status = 'active'`,
  )
    .bind(tenantId, repo.full_name)
    .first<{ projectId: string; name: string }>();
  if (elsewhere && elsewhere.projectId !== projectId) throw new ProjectError(`Das Repository gehört schon zum Projekt „${elsewhere.name}“.`, 409);
  if (elsewhere) {
    const row = await env.DB.prepare("SELECT id, is_primary FROM project_repositories WHERE tenant_id = ? AND project_id = ? AND lower(repo) = lower(?) AND status = 'active'")
      .bind(tenantId, projectId, repo.full_name)
      .first<{ id: string; is_primary: number }>();
    return { id: row?.id ?? "", primary: Boolean(row?.is_primary), created: false };
  }

  const visibility = repo.private ? "private" : "public";
  if (!project.repo) {
    // A project without a repository gets its first one as the primary: from now on the agents write there.
    await env.DB.prepare("/* tenant:parent */ UPDATE projects SET repo = ?, visibility = ?, default_branch = ? WHERE id = ?")
      .bind(repo.full_name, visibility, repo.default_branch, projectId)
      .run();
    await recordPrimary(env, tenantId, projectId, repo, input.actor);
    if (input.role) await setRepositoryRoleByName(env, tenantId, projectId, repo.full_name, input.role);
    const row = await env.DB.prepare("SELECT id FROM project_repositories WHERE tenant_id = ? AND project_id = ? AND is_primary = 1 AND status = 'active'")
      .bind(tenantId, projectId)
      .first<{ id: string }>();
    return { id: row?.id ?? "", primary: true, created: true };
  }
  const archived = await env.DB.prepare("SELECT id FROM project_repositories WHERE tenant_id = ? AND project_id = ? AND lower(repo) = lower(?) AND status = 'archived'")
    .bind(tenantId, projectId, repo.full_name)
    .first<{ id: string }>();
  if (archived) {
    await env.DB.prepare("UPDATE project_repositories SET status = 'active', is_primary = 0, role = ?, visibility = ?, default_branch = ? WHERE tenant_id = ? AND id = ?")
      .bind(input.role, visibility, repo.default_branch, tenantId, archived.id)
      .run();
    return { id: archived.id, primary: false, created: true };
  }
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO project_repositories (id, tenant_id, project_id, repo, role, is_primary, visibility, default_branch, created_by) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)",
  )
    .bind(id, tenantId, projectId, repo.full_name, input.role, visibility, repo.default_branch, input.actor)
    .run();
  return { id, primary: false, created: true };
}

async function setRepositoryRoleByName(env: Env, tenantId: string, projectId: string, fullName: string, role: RepositoryRole | null): Promise<void> {
  await env.DB.prepare("UPDATE project_repositories SET role = ? WHERE tenant_id = ? AND project_id = ? AND lower(repo) = lower(?) AND status = 'active'")
    .bind(role, tenantId, projectId, fullName)
    .run();
}

/** Changes what a repository is for. False when the project has no such repository. */
export async function setRepositoryRole(env: Env, tenantId: string, projectId: string, repositoryId: string, role: RepositoryRole | null): Promise<boolean> {
  const result = await env.DB.prepare("UPDATE project_repositories SET role = ? WHERE tenant_id = ? AND project_id = ? AND id = ? AND status = 'active'")
    .bind(role, tenantId, projectId, repositoryId)
    .run();
  return Boolean(result.meta.changes);
}

/** Detaches a further repository. The primary one stays until P2 makes it changeable: the agents write there. */
export async function detachRepository(env: Env, tenantId: string, projectId: string, repositoryId: string): Promise<{ repo: string }> {
  const row = await env.DB.prepare("SELECT repo, is_primary FROM project_repositories WHERE tenant_id = ? AND project_id = ? AND id = ? AND status = 'active'")
    .bind(tenantId, projectId, repositoryId)
    .first<{ repo: string; is_primary: number }>();
  if (!row) throw new ProjectError("Repository nicht gefunden.", 404);
  if (row.is_primary) throw new ProjectError("Das primäre Repository lässt sich nicht lösen; die Agenten arbeiten darin.", 409);
  await env.DB.prepare("UPDATE project_repositories SET status = 'archived' WHERE tenant_id = ? AND project_id = ? AND id = ?").bind(tenantId, projectId, repositoryId).run();
  return { repo: row.repo };
}
