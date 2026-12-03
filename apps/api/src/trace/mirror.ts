import type { Env } from "../env.ts";
import { inChunks, placeholdersFor } from "../platform/limits.ts";
import type { SqlStatement } from "../platform/ports.ts";
import type { GithubCommit, GithubPull, RepoReader } from "./github.ts";
import { encodePath } from "./github.ts";
import { cherryPickedFrom, coAuthors, parseBranch, parseRefs, type TicketRef, withoutAddresses } from "./refs.ts";

/**
 * Writes the Git mirror (ADR 0062, N3): commits, branch heads, pull requests and the tickets they name. Everything is
 * an upsert, so a webhook delivered twice, a catch-up over known history and a reconciliation all end in the same rows.
 * It speaks only through the SQL port and fetch, so it runs in the Worker and on the Node host alike.
 */

export interface MirrorProject {
  tenantId: string;
  projectId: string;
  repo: string;
}

/** A commit in the mirror's terms. `parents` is null when only a webhook told of it and GitHub was not asked. */
export interface MirrorCommit {
  sha: string;
  parents: string[] | null;
  message: string;
  authorName: string | null;
  authorEmail: string | null;
  authorLogin: string | null;
  committerLogin: string | null;
  authoredAt: number | null;
  committedAt: number;
}

const seconds = (date: string | null | undefined) => {
  const value = date ? Date.parse(date) : Number.NaN;
  return Number.isFinite(value) ? Math.floor(value / 1000) : null;
};

export function fromGithubCommit(commit: GithubCommit): MirrorCommit {
  const authoredAt = seconds(commit.commit.author?.date);
  return {
    sha: commit.sha.toLowerCase(),
    parents: (commit.parents ?? []).map((parent) => parent.sha.toLowerCase()),
    message: commit.commit.message ?? "",
    authorName: commit.commit.author?.name ?? null,
    authorEmail: commit.commit.author?.email ?? null,
    authorLogin: commit.author?.login ?? null,
    committerLogin: commit.committer?.login ?? null,
    authoredAt,
    committedAt: seconds(commit.commit.committer?.date) ?? authoredAt ?? Math.floor(Date.now() / 1000),
  };
}

/** A commit of a push payload: no parents there, GitHub is asked for them later. */
export function fromPushCommit(commit: { id: string; message?: string; timestamp?: string; author?: { name?: string; email?: string; username?: string } }): MirrorCommit {
  const at = seconds(commit.timestamp) ?? Math.floor(Date.now() / 1000);
  return {
    sha: commit.id.toLowerCase(),
    parents: null,
    message: commit.message ?? "",
    authorName: commit.author?.name ?? null,
    authorEmail: commit.author?.email ?? null,
    authorLogin: commit.author?.username ?? null,
    committerLogin: null,
    authoredAt: at,
    committedAt: at,
  };
}

/** The author's address as a hash with the tenant as salt: enough to match a person (ADR 0051), never the address (NV7). */
export async function addressHash(tenantId: string, email: string | null): Promise<string | null> {
  if (!email?.trim()) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${tenantId}:${email.trim().toLowerCase()}`));
  return [...new Uint8Array(digest)].slice(0, 16).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Every key of the tenant, aliases included, with its project. */
export async function tenantKeys(env: Env, tenantId: string): Promise<Map<string, string>> {
  const { results } = await env.DB.prepare(
    `SELECT key, id AS project_id FROM projects WHERE tenant_id = ? AND key IS NOT NULL
     UNION SELECT key, project_id FROM project_key_aliases WHERE tenant_id = ?`,
  ).bind(tenantId, tenantId).all<{ key: string; project_id: string }>();
  return new Map(results.map((row) => [row.key, row.project_id]));
}

/**
 * Looks up the tickets of many references at once (H2): one query per project and part of 90 numbers, not one per
 * reference. The answer tells for each reference which ticket it names, or null when there is none.
 */
async function ticketResolver(env: Env, tenantId: string, keys: Map<string, string>, refs: TicketRef[]): Promise<(ref: TicketRef) => string | null> {
  const wanted = new Map<string, Set<number>>();
  for (const ref of refs) {
    const projectId = keys.get(ref.key);
    if (projectId) wanted.set(projectId, (wanted.get(projectId) ?? new Set()).add(ref.number));
  }
  const ids = new Map<string, string>();
  for (const [projectId, numbers] of wanted) {
    for (const part of inChunks([...numbers])) {
      const { results } = await env.DB.prepare(`SELECT id, number FROM tasks WHERE tenant_id = ? AND project_id = ? AND number IN (${placeholdersFor(part)})`)
        .bind(tenantId, projectId, ...part).all<{ id: string; number: number }>();
      for (const row of results) ids.set(`${projectId}#${Number(row.number)}`, row.id);
    }
  }
  return (ref) => {
    const projectId = keys.get(ref.key);
    return projectId ? (ids.get(`${projectId}#${ref.number}`) ?? null) : null;
  };
}

/** The references that name an existing ticket, with its id. */
async function ticketsOf(env: Env, tenantId: string, keys: Map<string, string>, refs: TicketRef[]): Promise<{ taskId: string; ref: TicketRef }[]> {
  const ticketOf = await ticketResolver(env, tenantId, keys, refs);
  return refs.flatMap((ref) => {
    const taskId = ticketOf(ref);
    return taskId ? [{ taskId, ref }] : [];
  });
}

function linkStatement(env: Env, project: MirrorProject, taskId: string, kind: "commit" | "branch" | "pull_request", ref: string, action: "ref" | "close", source: string): SqlStatement {
  return env.DB.prepare(
    `INSERT INTO work_links (id, tenant_id, task_id, project_id, kind, ref, action, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, task_id, kind, project_id, ref, action) DO NOTHING`,
  ).bind(crypto.randomUUID(), project.tenantId, taskId, project.projectId, kind, ref, action, source);
}

async function runAll(env: Env, statements: SqlStatement[]): Promise<void> {
  for (let start = 0; start < statements.length; start += 50) await env.DB.batch(statements.slice(start, start + 50));
}

export interface Recorded {
  commits: number;
  /** Tickets named by what was recorded, for the live event. */
  taskIds: string[];
}

/** Stores commits and links them to the tickets their messages name; a cherry-pick takes over its original's tickets. */
export async function recordCommits(env: Env, project: MirrorProject, commits: MirrorCommit[], keys?: Map<string, string>): Promise<Recorded> {
  if (!commits.length) return { commits: 0, taskIds: [] };
  const known = keys ?? (await tenantKeys(env, project.tenantId));
  const keySet = new Set(known.keys());
  const statements: SqlStatement[] = [];
  const taskIds = new Set<string>();
  const picks: { sha: string; original: string }[] = [];
  // All references of the batch first, so their tickets cost one query per project and not one per reference.
  const parsed = commits.map((commit) => ({ commit, refs: parseRefs(commit.message, keySet, "message") }));
  const ticketOf = await ticketResolver(env, project.tenantId, known, parsed.flatMap((entry) => entry.refs));
  for (const { commit, refs } of parsed) {
    const message = withoutAddresses(commit.message).trim();
    const newline = message.indexOf("\n");
    const subject = (newline < 0 ? message : message.slice(0, newline)).trim().slice(0, 300) || "(ohne Betreff)";
    const body = newline < 0 ? null : message.slice(newline + 1).trim().slice(0, 4_000) || null;
    const authors = coAuthors(commit.message);
    statements.push(env.DB.prepare(
      `INSERT INTO git_commits (tenant_id, project_id, sha, parents, author_name, author_login, author_hash, committer_login, authored_at, committed_at, subject, body, co_authors)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, project_id, sha) DO UPDATE SET
         parents = COALESCE(excluded.parents, git_commits.parents),
         author_login = COALESCE(git_commits.author_login, excluded.author_login),
         committer_login = COALESCE(git_commits.committer_login, excluded.committer_login),
         committed_at = CASE WHEN excluded.parents IS NOT NULL THEN excluded.committed_at ELSE git_commits.committed_at END`,
    ).bind(
      project.tenantId, project.projectId, commit.sha, commit.parents ? JSON.stringify(commit.parents) : null,
      commit.authorName?.slice(0, 200) ?? null, commit.authorLogin, await addressHash(project.tenantId, commit.authorEmail), commit.committerLogin,
      commit.authoredAt, commit.committedAt, subject, body, authors.length ? JSON.stringify(authors) : null,
    ));
    for (const ref of refs) {
      const taskId = ticketOf(ref);
      if (!taskId) continue;
      statements.push(linkStatement(env, project, taskId, "commit", commit.sha, ref.action, ref.source));
      taskIds.add(taskId);
    }
    const original = cherryPickedFrom(commit.message);
    if (original) picks.push({ sha: commit.sha, original });
  }
  await runAll(env, statements);
  // After the batch, so an original stored in the same push is found too.
  const inherited: SqlStatement[] = [];
  const originals = new Map<string, { task_id: string; action: "ref" | "close"; source: string }[]>();
  for (const part of inChunks([...new Set(picks.map((pick) => pick.original))])) {
    const { results } = await env.DB.prepare(`SELECT ref, task_id, action, source FROM work_links WHERE tenant_id = ? AND project_id = ? AND kind = 'commit' AND ref IN (${placeholdersFor(part)})`)
      .bind(project.tenantId, project.projectId, ...part).all<{ ref: string; task_id: string; action: "ref" | "close"; source: string }>();
    for (const link of results) originals.set(link.ref, [...(originals.get(link.ref) ?? []), link]);
  }
  for (const pick of picks) {
    for (const link of originals.get(pick.original) ?? []) {
      inherited.push(linkStatement(env, project, link.task_id, "commit", pick.sha, link.action, link.source));
      taskIds.add(link.task_id);
    }
  }
  await runAll(env, inherited);
  return { commits: commits.length, taskIds: [...taskIds] };
}

/** Sets a branch or tag head, or removes it (sha null). A branch that names a ticket is linked to it. */
export async function setRef(env: Env, project: MirrorProject, kind: "branch" | "tag", name: string, sha: string | null, keys?: Map<string, string>): Promise<string[]> {
  if (!sha) {
    await env.DB.prepare("DELETE FROM git_refs WHERE tenant_id = ? AND project_id = ? AND kind = ? AND name = ?").bind(project.tenantId, project.projectId, kind, name).run();
    return [];
  }
  const statements: SqlStatement[] = [
    env.DB.prepare(
      `INSERT INTO git_refs (tenant_id, project_id, kind, name, sha) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, project_id, kind, name) DO UPDATE SET sha = excluded.sha, updated_at = unixepoch()`,
    ).bind(project.tenantId, project.projectId, kind, name, sha.toLowerCase()),
  ];
  const taskIds: string[] = [];
  if (kind === "branch") {
    const known = keys ?? (await tenantKeys(env, project.tenantId));
    const ref = parseBranch(name, new Set(known.keys()));
    for (const { taskId } of ref ? await ticketsOf(env, project.tenantId, known, [ref]) : []) {
      statements.push(linkStatement(env, project, taskId, "branch", name, "ref", "branch"));
      taskIds.push(taskId);
    }
  }
  await env.DB.batch(statements);
  return taskIds;
}

/** Stores a pull request and links it to the tickets of its title, its text and its branch. */
export async function recordPullRequest(env: Env, project: MirrorProject, pull: GithubPull, keys?: Map<string, string>): Promise<string[]> {
  const known = keys ?? (await tenantKeys(env, project.tenantId));
  const keySet = new Set(known.keys());
  const state = pull.merged || pull.merged_at ? "merged" : pull.state === "closed" ? "closed" : "open";
  const statements: SqlStatement[] = [
    env.DB.prepare(
      `INSERT INTO pull_requests (tenant_id, project_id, number, title, state, draft, head_ref, head_sha, base_ref, merge_commit_sha, author_login, url, created_at, updated_at, merged_at, closed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, project_id, number) DO UPDATE SET title = excluded.title, state = excluded.state, draft = excluded.draft,
         head_ref = excluded.head_ref, head_sha = excluded.head_sha, base_ref = excluded.base_ref, merge_commit_sha = excluded.merge_commit_sha,
         url = excluded.url, updated_at = excluded.updated_at, merged_at = excluded.merged_at, closed_at = excluded.closed_at`,
    ).bind(
      project.tenantId, project.projectId, pull.number, withoutAddresses(pull.title ?? "").slice(0, 300), state, pull.draft ? 1 : 0,
      pull.head?.ref ?? null, pull.head?.sha?.toLowerCase() ?? null, pull.base?.ref ?? null, state === "merged" ? pull.merge_commit_sha?.toLowerCase() ?? null : null,
      pull.user?.login ?? null, pull.html_url ?? null, seconds(pull.created_at), seconds(pull.updated_at), seconds(pull.merged_at), seconds(pull.closed_at),
    ),
  ];
  const refs = [...parseRefs(pull.title, keySet, "pr_title"), ...parseRefs(pull.body, keySet, "pr_body")];
  const branch = parseBranch(pull.head?.ref, keySet);
  if (branch) refs.push(branch);
  const taskIds = new Set<string>();
  for (const { taskId, ref } of await ticketsOf(env, project.tenantId, known, refs)) {
    statements.push(linkStatement(env, project, taskId, "pull_request", String(pull.number), ref.action, ref.source));
    taskIds.add(taskId);
  }
  await env.DB.batch(statements);
  return [...taskIds];
}

/** The CI state of a commit: success, failure or pending, from all its check suites. */
export async function setCiState(env: Env, project: MirrorProject, sha: string, state: "success" | "failure" | "pending", url: string | null): Promise<boolean> {
  const result = await env.DB.prepare("UPDATE git_commits SET ci_state = ?, ci_url = COALESCE(?, ci_url) WHERE tenant_id = ? AND project_id = ? AND sha = ?")
    .bind(state, url, project.tenantId, project.projectId, sha.toLowerCase()).run();
  return result.meta.changes > 0;
}

/** Which of these SHAs the mirror already has with their parents. */
async function knownWithParents(env: Env, project: MirrorProject, shas: string[]): Promise<Set<string>> {
  const known = new Set<string>();
  for (const part of inChunks(shas)) {
    const { results } = await env.DB.prepare(
      `SELECT sha FROM git_commits WHERE tenant_id = ? AND project_id = ? AND parents IS NOT NULL AND sha IN (${placeholdersFor(part)})`,
    ).bind(project.tenantId, project.projectId, ...part).all<{ sha: string }>();
    for (const row of results) known.add(row.sha);
  }
  return known;
}

/**
 * The commits behind a head that the mirror does not have yet, newest first, from GitHub's commit list. It stops at
 * the first page that reaches known history, or at `max`; a force-push or a new branch needs no special case.
 */
export async function newCommitsBehind(env: Env, project: MirrorProject, reader: RepoReader, head: string, max = 300): Promise<MirrorCommit[]> {
  const found: MirrorCommit[] = [];
  for (let page = 1; found.length < max; page += 1) {
    const list = await reader.get<GithubCommit[]>(`/repos/${encodePath(project.repo)}/commits?sha=${encodeURIComponent(head)}&per_page=100&page=${page}`);
    if (!list?.length) break;
    const known = await knownWithParents(env, project, list.map((commit) => commit.sha.toLowerCase()));
    found.push(...list.filter((commit) => !known.has(commit.sha.toLowerCase())).map(fromGithubCommit));
    if (known.size || list.length < 100) break;
  }
  return found.slice(0, max);
}
