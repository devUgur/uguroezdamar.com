import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { findTaskIdByKey, parseTaskKey, taskKey } from "./keys.ts";
import { gitHealth } from "./health.ts";
import { checkTracePolicy, parseTracePolicy } from "./policy.ts";
import { inChunks } from "../platform/limits.ts";
import { syncProject } from "./sync.ts";

/**
 * The Git mirror over HTTP (ADR 0062, N3; plan section 7.4). Read routes for every caller of the tenant, the
 * catch-up only for the owner. The office's graph (N6) and the ticket's development block (N7) build on these.
 *
 * GET  /api/projects/:id/git/log?limit=&before=&ticket=&q=   commits, newest first, with parents, heads, tickets, CI
 * GET  /api/projects/:id/git/refs                            branches and tags, and how far the catch-up got
 * GET  /api/projects/:id/git/health                          is the tracing well: webhook, head, inbox, closings (H4)
 * POST /api/projects/:id/git/sync                            read the repository again (github:write)
 */

interface CommitRow {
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

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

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

const placeholders = (count: number) => Array.from({ length: count }, () => "?").join(", ");

async function gitLog(env: Env, tenantId: string, projectId: string, url: URL): Promise<Response> {
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 100) || 100, 1), 500);
  const before = parseCursor(url.searchParams.get("before"));
  if (url.searchParams.get("before") && !before) return json({ error: "before: <Zeitpunkt>:<SHA> erwartet" }, 400);
  const conditions: string[] = [];
  const binds: unknown[] = [];
  if (before) {
    conditions.push("(c.committed_at < ? OR (c.committed_at = ? AND c.sha < ?))");
    binds.push(before.at, before.at, before.sha);
  }
  const ticket = url.searchParams.get("ticket");
  if (ticket) {
    if (!parseTaskKey(ticket)) return json({ error: "ticket: Schlüssel wie UGR-42 erwartet" }, 400);
    const taskId = await findTaskIdByKey(env, tenantId, ticket);
    if (!taskId) return json({ commits: [], next: null });
    conditions.push("EXISTS (SELECT 1 FROM work_links l WHERE l.tenant_id = c.tenant_id AND l.project_id = c.project_id AND l.kind = 'commit' AND l.ref = c.sha AND l.task_id = ?)");
    binds.push(taskId);
  }
  const query = url.searchParams.get("q")?.trim().slice(0, 100);
  if (query) {
    conditions.push("(lower(c.subject) LIKE ? OR c.sha LIKE ?)");
    binds.push(`%${query.toLowerCase()}%`, `${query.toLowerCase()}%`);
  }
  const { results: commits } = await env.DB.prepare(
    `SELECT c.sha, c.parents, c.author_name, c.author_login, c.authored_at, c.committed_at, c.subject, c.body, c.co_authors, c.ci_state, c.ci_url
       FROM git_commits c WHERE c.tenant_id = ? AND c.project_id = ?${conditions.map((condition) => ` AND ${condition}`).join("")}
      ORDER BY c.committed_at DESC, c.sha DESC LIMIT ?`,
  ).bind(tenantId, projectId, ...binds, limit + 1).all<CommitRow>();
  const page = commits.slice(0, limit);
  const shas = page.map((commit) => commit.sha);
  // A page holds up to 500 commits; D1 binds at most 100 values per statement, so refs and links come in parts.
  const refs: { results: { kind: string; name: string; sha: string }[] } = { results: [] };
  const links: { results: LinkRow[] } = { results: [] };
  for (const part of inChunks(shas)) {
    const [partRefs, partLinks] = await Promise.all([
      env.DB.prepare(`SELECT kind, name, sha FROM git_refs WHERE tenant_id = ? AND project_id = ? AND sha IN (${placeholders(part.length)})`)
        .bind(tenantId, projectId, ...part).all<{ kind: string; name: string; sha: string }>(),
      env.DB.prepare(
        `SELECT l.ref, l.task_id, l.action, l.source, t.title, t.status, t.number, p.key AS project_key
           FROM work_links l JOIN tasks t ON t.tenant_id = l.tenant_id AND t.id = l.task_id
           LEFT JOIN projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id
          WHERE l.tenant_id = ? AND l.project_id = ? AND l.kind = 'commit' AND l.ref IN (${placeholders(part.length)})`,
      ).bind(tenantId, projectId, ...part).all<LinkRow>(),
    ]);
    refs.results.push(...partRefs.results);
    links.results.push(...partLinks.results);
  }
  const last = page.at(-1);
  return json({
    commits: page.map((commit) => ({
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
      refs: refs.results.filter((ref) => ref.sha === commit.sha).map(({ kind, name }) => ({ kind, name })),
      tickets: links.results.filter((link) => link.ref === commit.sha).map((link) => ({
        id: link.task_id, key: taskKey(link.project_key, link.number), title: link.title, status: link.status, action: link.action, source: link.source,
      })),
    })),
    next: commits.length > limit && last ? `${last.committed_at}:${last.sha}` : null,
  });
}

async function gitRefs(env: Env, tenantId: string, projectId: string): Promise<Response> {
  const [refs, pulls, sync] = await Promise.all([
    env.DB.prepare("SELECT kind, name, sha, updated_at FROM git_refs WHERE tenant_id = ? AND project_id = ? ORDER BY kind, name")
      .bind(tenantId, projectId).all<{ kind: string; name: string; sha: string; updated_at: number }>(),
    env.DB.prepare("SELECT number, title, state, draft, head_ref, head_sha, base_ref, url FROM pull_requests WHERE tenant_id = ? AND project_id = ? AND state = 'open' ORDER BY number DESC LIMIT 100")
      .bind(tenantId, projectId).all<{ number: number; title: string; state: string; draft: number; head_ref: string | null; head_sha: string | null; base_ref: string | null; url: string | null }>(),
    env.DB.prepare("SELECT ref, done, commits, error, updated_at FROM git_sync_state WHERE tenant_id = ? AND project_id = ? ORDER BY ref")
      .bind(tenantId, projectId).all<{ ref: string; done: number; commits: number; error: string | null; updated_at: number }>(),
  ]);
  return json({
    refs: refs.results.map((ref) => ({ kind: ref.kind, name: ref.name, sha: ref.sha, updatedAt: ref.updated_at })),
    pullRequests: pulls.results.map((pull) => ({ number: pull.number, title: pull.title, state: pull.state, draft: Boolean(pull.draft), headRef: pull.head_ref, headSha: pull.head_sha, baseRef: pull.base_ref, url: pull.url })),
    sync: sync.results.map((state) => ({ ref: state.ref, done: Boolean(state.done), commits: state.commits, error: state.error, updatedAt: state.updated_at })),
  });
}

/** GET and PUT /api/projects/:id/trace-policy: how far Git may move the project's tickets (N5). */
async function tracePolicy(request: Request, env: Env, caller: Caller, projectId: string): Promise<Response> {
  const row = await env.DB.prepare("SELECT trace_policy FROM projects WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, projectId).first<{ trace_policy: string | null }>();
  if (!row) return json({ error: "Projekt nicht gefunden" }, 404);
  const current = parseTracePolicy(row.trace_policy);
  if (request.method === "GET") return json(current);
  if (request.method !== "PUT") return json({ error: "Methode nicht erlaubt" }, 405);
  if (!caller.scopes.includes("github:write")) return json({ error: "Nur der Owner legt fest, was Git an Tickets ändert." }, 403);
  const next = checkTracePolicy(await request.json().catch(() => null), current);
  if ("error" in next) return json({ error: next.error }, 400);
  await env.DB.prepare("UPDATE projects SET trace_policy = ? WHERE tenant_id = ? AND id = ?").bind(JSON.stringify(next), caller.tenantId, projectId).run();
  await emit(env, { tenantId: caller.tenantId, projectId, type: "git_updated", data: { kind: "policy", policy: next, by: caller.actor } });
  return json(next);
}

export async function handleGit(request: Request, env: Env, caller: Caller, path: string, url: URL): Promise<Response | null> {
  const policy = path.match(/^\/api\/projects\/([a-z0-9-]{1,40})\/trace-policy$/);
  if (policy) return tracePolicy(request, env, caller, policy[1] ?? "");
  const match = path.match(/^\/api\/projects\/([a-z0-9-]{1,40})\/git\/(log|refs|sync|health)$/);
  if (!match) return null;
  const projectId = match[1] ?? "";
  const route = match[2];
  const project = await env.DB.prepare("SELECT repo FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, projectId).first<{ repo: string | null }>();
  if (!project) return json({ error: "Projekt nicht gefunden" }, 404);
  if (route === "log" && request.method === "GET") return gitLog(env, caller.tenantId, projectId, url);
  if (route === "refs" && request.method === "GET") return gitRefs(env, caller.tenantId, projectId);
  if (route === "health" && request.method === "GET") {
    const health = await gitHealth(env, caller.tenantId, projectId);
    return health ? json(health) : json({ error: "Das Projekt hat kein Repository." }, 409);
  }
  if (route === "sync" && request.method === "POST") {
    if (!caller.scopes.includes("github:write")) return json({ error: "Nur der Owner liest ein Repository neu ein." }, 403);
    if (!project.repo) return json({ error: "Das Projekt hat kein Repository." }, 409);
    const report = await syncProject(env, caller.tenantId, projectId, 25);
    if (!report) return json({ error: "Projekt nicht gefunden" }, 404);
    // GitHub's failure is the answer, not an empty mirror (plan 7.4).
    if (report.error && !report.commits && !report.changed) return json({ error: report.error, report }, 502);
    await emit(env, { tenantId: caller.tenantId, projectId, type: "git_updated", data: { kind: "sync", commits: report.commits, changed: report.changed, by: caller.actor } });
    return json(report);
  }
  return json({ error: "Methode nicht erlaubt" }, 405);
}
