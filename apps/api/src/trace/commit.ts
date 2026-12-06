import type { Env } from "../env.ts";
import { encodePath, repoReader, TraceGithubError } from "./github.ts";
import { COMMIT_COLUMNS, type CommitRow, presentCommits } from "./log.ts";

/**
 * One commit of the mirror in detail (ADR 0062, N6; plan section 7.1): the mirror's row with tickets and pull requests,
 * and the changed files from GitHub. Diffs are never stored in the database: GitHub's answer is kept in the key-value
 * store per SHA, because a commit never changes.
 *
 * GET /api/projects/:id/git/commits/:sha              commit, pull requests, files without patches
 * GET /api/projects/:id/git/commits/:sha/diff?path=   the patch of one file
 */

interface GithubCommitDetail {
  html_url?: string;
  stats?: { additions?: number; deletions?: number; total?: number };
  files?: { filename: string; previous_filename?: string; status: string; additions: number; deletions: number; patch?: string }[];
}

export interface ChangedFile {
  path: string;
  previousPath: string | null;
  status: string;
  additions: number;
  deletions: number;
  /** null: GitHub sends no patch (binary, too large) or it was cut here. */
  patch: string | null;
  /** Why there is no patch, in the owner's words. */
  note: string | null;
}

interface CachedCommit {
  url: string | null;
  additions: number;
  deletions: number;
  files: ChangedFile[];
  /** GitHub lists at most 300 files per page; more are on GitHub only. */
  truncated: boolean;
}

/** A patch above this is shown as a link to GitHub, not in the office. */
const PATCH_LIMIT = 100_000;
/** All patches of one commit together; the rest only on GitHub. KV holds 25 MB per value, the browser wants less. */
const TOTAL_LIMIT = 2_000_000;
const CACHE_SECONDS = 30 * 24 * 3600;
const SHA = /^[0-9a-f]{40}$/;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

/** GitHub's files of a commit, cut to what the office shows. */
export function trimFiles(files: NonNullable<GithubCommitDetail["files"]>): ChangedFile[] {
  let total = 0;
  return files.map((file) => {
    const patch = file.patch ?? null;
    const fits = patch !== null && patch.length <= PATCH_LIMIT && total + patch.length <= TOTAL_LIMIT;
    if (fits) total += patch.length;
    return {
      path: file.filename,
      previousPath: file.previous_filename ?? null,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      patch: fits ? patch : null,
      note: patch === null ? (file.additions + file.deletions ? "GitHub zeigt für diese Datei keinen Diff (zu groß oder binär)." : null) : fits ? null : "Diff zu groß für das Office.",
    };
  });
}

/** The files of a commit from the cache or from GitHub; a TraceGithubError when GitHub can't be asked. */
async function commitFiles(env: Env, tenantId: string, repo: string, sha: string): Promise<CachedCommit | null> {
  const key = `git-commit:v1:${tenantId}:${repo}:${sha}`;
  const cached = await env.CONFIG.get(key);
  if (cached) {
    try {
      return JSON.parse(cached) as CachedCommit;
    } catch {
      // A broken entry is read again from GitHub.
    }
  }
  const reader = await repoReader(env, tenantId, repo, 3);
  const detail = await reader.get<GithubCommitDetail>(`/repos/${encodePath(repo)}/commits/${sha}?per_page=300`);
  if (!detail) return null;
  const files = detail.files ?? [];
  const entry: CachedCommit = {
    url: detail.html_url ?? null,
    additions: detail.stats?.additions ?? 0,
    deletions: detail.stats?.deletions ?? 0,
    files: trimFiles(files),
    truncated: files.length >= 300,
  };
  await env.CONFIG.put(key, JSON.stringify(entry), { expirationTtl: CACHE_SECONDS });
  return entry;
}

async function mirrorCommit(env: Env, tenantId: string, projectId: string, sha: string) {
  const row = await env.DB.prepare(`SELECT ${COMMIT_COLUMNS} FROM git_commits c WHERE c.tenant_id = ? AND c.project_id = ? AND c.sha = ?`)
    .bind(tenantId, projectId, sha).first<CommitRow>();
  if (!row) return null;
  const [commit] = await presentCommits(env, tenantId, projectId, [row]);
  return commit ?? null;
}

async function pullRequestsOf(env: Env, tenantId: string, projectId: string, sha: string) {
  const { results } = await env.DB.prepare(
    `SELECT number, title, state, draft, head_ref, base_ref, author_login, url FROM pull_requests
      WHERE tenant_id = ? AND project_id = ? AND (head_sha = ? OR merge_commit_sha = ?) ORDER BY number DESC LIMIT 10`,
  ).bind(tenantId, projectId, sha, sha).all<{ number: number; title: string; state: string; draft: number; head_ref: string | null; base_ref: string | null; author_login: string | null; url: string | null }>();
  return results.map((pull) => ({ number: pull.number, title: pull.title, state: pull.state, draft: Boolean(pull.draft), headRef: pull.head_ref, baseRef: pull.base_ref, authorLogin: pull.author_login, url: pull.url }));
}

/** GET …/git/commits/:sha and …/git/commits/:sha/diff for a project with this repository. */
export async function handleCommit(env: Env, tenantId: string, projectId: string, repo: string | null, sha: string, diff: boolean, url: URL): Promise<Response> {
  if (!SHA.test(sha)) return json({ error: "SHA mit 40 Zeichen erwartet" }, 400);
  const commit = await mirrorCommit(env, tenantId, projectId, sha);
  if (!commit) return json({ error: "Commit nicht im Spiegel" }, 404);
  let files: CachedCommit | null = null;
  let filesError: string | null = repo ? null : "Das Projekt hat kein Repository.";
  if (repo) {
    try {
      files = await commitFiles(env, tenantId, repo, sha);
      if (!files) filesError = "GitHub kennt diesen Commit nicht mehr (Force-Push?).";
    } catch (error) {
      if (!(error instanceof TraceGithubError)) throw error;
      filesError = error.message;
    }
  }
  if (diff) {
    const path = url.searchParams.get("path") ?? "";
    if (!files) return json({ error: filesError ?? "Keine Dateien" }, 502);
    const file = files.files.find((entry) => entry.path === path);
    if (!file) return json({ error: "Datei gehört nicht zu diesem Commit" }, 404);
    return json({ path: file.path, patch: file.patch, note: file.note });
  }
  return json({
    commit,
    url: files?.url ?? (repo ? `https://github.com/${repo}/commit/${sha}` : null),
    pullRequests: await pullRequestsOf(env, tenantId, projectId, sha),
    files: files ? { additions: files.additions, deletions: files.deletions, truncated: files.truncated, list: files.files.map(({ patch, ...file }) => ({ ...file, hasPatch: patch !== null })) } : null,
    filesError,
  });
}
