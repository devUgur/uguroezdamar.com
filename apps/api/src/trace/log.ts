import type { Env } from "../env.ts";
import { inChunks, placeholdersFor } from "../platform/limits.ts";
import { findTaskIdByKey, parseTaskKey, taskKey } from "./keys.ts";

/**
 * Reading the Git mirror (ADR 0062, N3 and N6): a page of commits with their parents, the branch and tag heads on them,
 * the tickets they name and their CI. The office's graph draws from this; the commit detail uses the same shape.
 */

export const COMMIT_COLUMNS = "c.sha, c.parents, c.author_name, c.author_login, c.authored_at, c.committed_at, c.subject, c.body, c.co_authors, c.ci_state, c.ci_url";

export interface CommitRow {
  sha: string;
  parents: string | null;
  author_name: string | null;
  author_login: string | null;
  authored_at: number | null;
  committed_at: number;
  subject: string;
  body: string | null;
  co_authors: string | null;
  ci_state: string | null;
  ci_url: string | null;
}

interface LinkRow {
  ref: string;
  task_id: string;
  action: "ref" | "close";
  source: string;
  title: string;
  status: string;
  number: number | null;
  project_key: string | null;
}

export type LogQuery = { ok: true; conditions: string[]; binds: unknown[]; empty: boolean } | { ok: false; error: string };

const parseList = (value: string | null): string[] => {
  try {
    const list: unknown = value ? JSON.parse(value) : [];
    return Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
};

/** "<committed_at>:<sha>" of the last commit of a page: where the next one starts. */
function parseCursor(value: string | null): { at: number; sha: string } | null {
  const match = /^(\d{1,12}):([0-9a-f]{40})$/.exec(value ?? "");
  return match ? { at: Number(match[1]), sha: match[2] ?? "" } : null;
}

/** The filters of GET …/git/log as SQL: page cursor, ticket key, text or SHA prefix, author, and "only without ticket". */
async function logQuery(env: Env, tenantId: string, url: URL): Promise<LogQuery> {
  const conditions: string[] = [];
  const binds: unknown[] = [];
  const before = parseCursor(url.searchParams.get("before"));
  if (url.searchParams.get("before") && !before) return { ok: false, error: "before: <Zeitpunkt>:<SHA> erwartet" };
  if (before) {
    conditions.push("(c.committed_at < ? OR (c.committed_at = ? AND c.sha < ?))");
    binds.push(before.at, before.at, before.sha);
  }
  const ticket = url.searchParams.get("ticket");
  if (ticket) {
    if (!parseTaskKey(ticket)) return { ok: false, error: "ticket: Schlüssel wie UGR-42 erwartet" };
    const taskId = await findTaskIdByKey(env, tenantId, ticket);
    if (!taskId) return { ok: true, conditions, binds, empty: true };
    conditions.push("EXISTS (SELECT 1 FROM work_links l WHERE l.tenant_id = c.tenant_id AND l.project_id = c.project_id AND l.kind = 'commit' AND l.ref = c.sha AND l.task_id = ?)");
    binds.push(taskId);
  }
  if (url.searchParams.get("unlinked") === "1") {
    conditions.push("NOT EXISTS (SELECT 1 FROM work_links l WHERE l.tenant_id = c.tenant_id AND l.project_id = c.project_id AND l.kind = 'commit' AND l.ref = c.sha)");
  }
  const author = url.searchParams.get("author")?.trim().slice(0, 100);
  if (author) {
    conditions.push("(lower(c.author_login) = ? OR lower(c.author_name) = ?)");
    binds.push(author.toLowerCase(), author.toLowerCase());
  }
  const query = url.searchParams.get("q")?.trim().slice(0, 100);
  if (query) {
    conditions.push("(lower(c.subject) LIKE ? OR c.sha LIKE ?)");
    binds.push(`%${query.toLowerCase()}%`, `${query.toLowerCase()}%`);
  }
  return { ok: true, conditions, binds, empty: false };
}

/** Commits of the mirror as the API shows them: with the heads on them and the tickets they name. */
export async function presentCommits(env: Env, tenantId: string, projectId: string, rows: CommitRow[]) {
  const shas = rows.map((commit) => commit.sha);
  const refs: { kind: string; name: string; sha: string }[] = [];
  const links: LinkRow[] = [];
  // D1 binds at most 100 values per statement, so refs and links come in parts.
  for (const part of inChunks(shas)) {
    const [partRefs, partLinks] = await Promise.all([
      env.DB.prepare(`SELECT kind, name, sha FROM git_refs WHERE tenant_id = ? AND project_id = ? AND sha IN (${placeholdersFor(part)})`)
        .bind(tenantId, projectId, ...part).all<{ kind: string; name: string; sha: string }>(),
      env.DB.prepare(
        `SELECT l.ref, l.task_id, l.action, l.source, t.title, t.status, t.number, p.key AS project_key
           FROM work_links l JOIN tasks t ON t.tenant_id = l.tenant_id AND t.id = l.task_id
           LEFT JOIN projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id
          WHERE l.tenant_id = ? AND l.project_id = ? AND l.kind = 'commit' AND l.ref IN (${placeholdersFor(part)})`,
      ).bind(tenantId, projectId, ...part).all<LinkRow>(),
    ]);
    refs.push(...partRefs.results);
    links.push(...partLinks.results);
  }
  return rows.map((commit) => ({
    sha: commit.sha,
    parents: commit.parents === null ? null : parseList(commit.parents),
    subject: commit.subject,
    body: commit.body,
    authorName: commit.author_name,
    authorLogin: commit.author_login,
    coAuthors: parseList(commit.co_authors),
    authoredAt: commit.authored_at,
    committedAt: commit.committed_at,
    ci: commit.ci_state ? { state: commit.ci_state, url: commit.ci_url } : null,
    refs: refs.filter((ref) => ref.sha === commit.sha).map(({ kind, name }) => ({ kind, name })),
    tickets: links.filter((link) => link.ref === commit.sha).map((link) => ({
      id: link.task_id, key: taskKey(link.project_key, link.number), title: link.title, status: link.status, action: link.action, source: link.source,
    })),
  }));
}

/** GET /api/projects/:id/git/log?limit=&before=&ticket=&q=&author=&unlinked=1: one page, newest first. */
export async function gitLog(env: Env, tenantId: string, projectId: string, url: URL): Promise<{ status: number; body: unknown }> {
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 100) || 100, 1), 500);
  const query = await logQuery(env, tenantId, url);
  if (!query.ok) return { status: 400, body: { error: query.error } };
  if (query.empty) return { status: 200, body: { commits: [], next: null } };
  const { results: commits } = await env.DB.prepare(
    `SELECT ${COMMIT_COLUMNS} FROM git_commits c WHERE c.tenant_id = ? AND c.project_id = ?${query.conditions.map((condition) => ` AND ${condition}`).join("")}
      ORDER BY c.committed_at DESC, c.sha DESC LIMIT ?`,
  ).bind(tenantId, projectId, ...query.binds, limit + 1).all<CommitRow>();
  const page = commits.slice(0, limit);
  const last = page.at(-1);
  return {
    status: 200,
    body: { commits: await presentCommits(env, tenantId, projectId, page), next: commits.length > limit && last ? `${last.committed_at}:${last.sha}` : null },
  };
}
