import type { Env } from "../env.ts";
import { loadGithubApp } from "../github/app-store.ts";
import { syncEnvironments } from "../environments/sync.ts";
import { githubMode } from "../github/credentials.ts";
import { followDev } from "../work/dev-health.ts";
import { encodePath, type GithubCommit, type RepoReader, repoReader, TraceGithubError } from "./github.ts";
import { fromGithubCommit, type MirrorProject, newCommitsBehind, recordCommits, setRef, tenantKeys } from "./mirror.ts";

/**
 * Fills the Git mirror where no webhook did (ADR 0062, N3): the catch-up reads the history of the integration and
 * default branch page by page, at most 2,000 commits or twelve months (NV8), and goes on where it stopped; the
 * reconciliation compares GitHub's branch heads with the mirror and fetches what a lost webhook left out. Both run in
 * the cron and on the owner's "Neu einlesen", always within a budget of requests. The same reader then takes the
 * manifest and the deployments along (environments/sync.ts, ADR 0063).
 */
export const HISTORY_LIMIT = 2_000;
const HISTORY_DAYS = 365;
const PAGE = 100;
/** Requests a project may spend in one cron tick, and all projects together. */
const CRON_BUDGET_PER_PROJECT = 8;
const CRON_BUDGET = 48;

interface ProjectRow {
  id: string;
  tenant_id: string;
  repo: string;
  default_branch: string | null;
  write_mode: string | null;
}

export interface SyncReport {
  projectId: string;
  /** Branch heads that moved or were removed since the mirror last saw them. */
  changed: number;
  removed: number;
  /** Commits stored in this run. */
  commits: number;
  /** Per branch of the catch-up: how far it got. */
  history: { ref: string; commits: number; done: boolean; error: string | null }[];
  /** The manifest when it was read again, and the deployments taken over (ADR 0063, E1). */
  environments: { manifest: string | null; deployments: number; error: string | null } | null;
  error: string | null;
}

const branchesOf = (project: ProjectRow) => [...new Set([project.write_mode === "dev-first" ? "dev" : project.default_branch || "main", project.default_branch || "main"])];

async function saveState(env: Env, mirror: MirrorProject, ref: string, state: { cursor: number; done: boolean; commits: number; error: string | null }): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO git_sync_state (tenant_id, project_id, ref, cursor, done, commits, error) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, project_id, ref) DO UPDATE SET cursor = excluded.cursor, done = excluded.done, commits = excluded.commits, error = excluded.error, updated_at = unixepoch()`,
  ).bind(mirror.tenantId, mirror.projectId, ref, state.cursor, state.done ? 1 : 0, state.commits, state.error?.slice(0, 300) ?? null).run();
}

/** GitHub's branch heads against the mirror's: moved heads get their new commits, gone branches leave the mirror. */
async function reconcile(env: Env, mirror: MirrorProject, reader: RepoReader, first: string[], keys: Map<string, string>): Promise<{ changed: number; removed: number; commits: number }> {
  const branches = await reader.get<{ name: string; commit: { sha: string } }[]>(`/repos/${encodePath(mirror.repo)}/branches?per_page=100`);
  if (!branches) return { changed: 0, removed: 0, commits: 0 };
  const { results } = await env.DB.prepare("SELECT name, sha FROM git_refs WHERE tenant_id = ? AND project_id = ? AND kind = 'branch'")
    .bind(mirror.tenantId, mirror.projectId).all<{ name: string; sha: string }>();
  const mirrored = new Map(results.map((row) => [row.name, row.sha]));
  const moved = branches
    .filter((branch) => mirrored.get(branch.name) !== branch.commit.sha.toLowerCase())
    .sort((a, b) => Number(first.includes(b.name)) - Number(first.includes(a.name)));
  let changed = 0;
  let commits = 0;
  for (const branch of moved) {
    if (reader.left() < 2) break;
    commits += (await recordCommits(env, mirror, await newCommitsBehind(env, mirror, reader, branch.commit.sha, PAGE), keys)).commits;
    await setRef(env, mirror, "branch", branch.name, branch.commit.sha, keys);
    changed += 1;
  }
  // Only a complete list says a branch is gone.
  let removed = 0;
  if (branches.length < 100) {
    const present = new Set(branches.map((branch) => branch.name));
    for (const name of mirrored.keys()) {
      if (present.has(name)) continue;
      await setRef(env, mirror, "branch", name, null);
      removed += 1;
    }
  }
  return { changed, removed, commits };
}

/** Reads older history of one branch, page by page from where the last run stopped. */
async function catchUp(env: Env, mirror: MirrorProject, reader: RepoReader, ref: string, keys: Map<string, string>): Promise<{ ref: string; commits: number; done: boolean; error: string | null }> {
  const saved = await env.DB.prepare("SELECT cursor, done, commits FROM git_sync_state WHERE tenant_id = ? AND project_id = ? AND ref = ?")
    .bind(mirror.tenantId, mirror.projectId, ref).first<{ cursor: number; done: number; commits: number }>();
  const state = { cursor: saved?.cursor ?? 1, done: Boolean(saved?.done), commits: saved?.commits ?? 0, error: null as string | null };
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString();
  try {
    while (!state.done && reader.left() > 0) {
      const list = await reader.get<GithubCommit[]>(`/repos/${encodePath(mirror.repo)}/commits?sha=${encodeURIComponent(ref)}&per_page=${PAGE}&page=${state.cursor}&since=${since}`);
      await recordCommits(env, mirror, (list ?? []).map(fromGithubCommit), keys);
      state.cursor += 1;
      state.commits += list?.length ?? 0;
      state.done = !list || list.length < PAGE || state.commits >= HISTORY_LIMIT;
    }
  } catch (error) {
    if (!(error instanceof TraceGithubError)) throw error;
    // A spent budget or GitHub's rate limit is no fault: the next run goes on from the same page.
    if (error.status !== 429) state.error = error.message;
  }
  await saveState(env, mirror, ref, state);
  return { ref, commits: state.commits, done: state.done, error: state.error };
}

/** Reconciles and catches up one project within `budget` requests. */
export async function syncProject(env: Env, tenantId: string, projectId: string, budget = 20): Promise<SyncReport | null> {
  const project = await env.DB.prepare("SELECT id, tenant_id, repo, default_branch, write_mode FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'")
    .bind(tenantId, projectId).first<ProjectRow>();
  if (!project?.repo) return null;
  const mirror: MirrorProject = { tenantId, projectId, repo: project.repo };
  const report: SyncReport = { projectId, changed: 0, removed: 0, commits: 0, history: [], environments: null, error: null };
  let reader: RepoReader;
  try {
    reader = await repoReader(env, tenantId, project.repo, budget);
  } catch (error) {
    if (!(error instanceof TraceGithubError)) throw error;
    report.error = error.message;
    await saveState(env, mirror, "*", { cursor: 1, done: false, commits: 0, error: error.message });
    return report;
  }
  const keys = await tenantKeys(env, tenantId);
  const branches = branchesOf(project);
  try {
    Object.assign(report, await reconcile(env, mirror, reader, branches, keys));
  } catch (error) {
    if (!(error instanceof TraceGithubError)) throw error;
    report.error = error.message;
  }
  // Before the old history: what is deployed now matters more than last year's commits.
  report.environments = await syncEnvironments(env, { tenantId, projectId, repo: project.repo, integration: branches[0] ?? "main" }, reader);
  // The cron makes up for a deployment event that never arrived: the incident and its ticket follow the mirror's state.
  await followDev(env, tenantId, projectId).catch((error: unknown) => console.error("[trace] dev follow-up failed", projectId, error instanceof Error ? error.message : error));
  for (const ref of branches) {
    if (reader.left() <= 0) break;
    report.history.push(await catchUp(env, mirror, reader, ref, keys));
  }
  return report;
}

/** The cron's share: every active project with a repository, within a total budget. Quiet without GitHub access. */
export async function syncAllProjects(env: Env): Promise<number> {
  await loadGithubApp(env);
  if (githubMode(env) === "none") return 0;
  const { results } = await env.DB.prepare(
    "/* tenant:platform */ SELECT tenant_id, id FROM projects WHERE status = 'active' AND repo IS NOT NULL AND repo <> '' ORDER BY tenant_id, id",
  ).all<{ tenant_id: string; id: string }>();
  let left = CRON_BUDGET;
  let synced = 0;
  // Each tick starts at another project, so with many projects none waits behind the others for ever.
  const start = results.length ? Math.floor(Date.now() / 900_000) % results.length : 0;
  for (const project of [...results.slice(start), ...results.slice(0, start)]) {
    if (left < 2) break;
    const budget = Math.min(CRON_BUDGET_PER_PROJECT, left);
    try {
      const report = await syncProject(env, project.tenant_id, project.id, budget);
      if (report && !report.error) synced += 1;
    } catch (error) {
      console.error("[git] sync failed", project.id, error instanceof Error ? error.message : error);
    }
    left -= budget;
  }
  return synced;
}
