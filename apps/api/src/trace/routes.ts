import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { BROWSE_ROUTES, type BrowseRoute, handleBrowse } from "./browse.ts";
import { handleCommit } from "./commit.ts";
import { gitHealth } from "./health.ts";
import { gitLog } from "./log.ts";
import { checkTracePolicy, parseTracePolicy } from "./policy.ts";
import { syncProject } from "./sync.ts";

/**
 * The Git mirror over HTTP (ADR 0062, N3; plan section 7.4). Read routes for every caller of the tenant, the
 * catch-up only for the owner. The office's graph (N6) and the ticket's development block (N7) build on these.
 *
 * GET  /api/projects/:id/git/log?limit=&before=&ticket=&q=&author=&unlinked=1   commits, newest first, with parents, heads, tickets, CI
 * GET  /api/projects/:id/git/refs                            branches and tags, the integration branch, and how far the catch-up got
 * GET  /api/projects/:id/git/commits/:sha                    one commit with pull requests and changed files (commit.ts)
 * GET  /api/projects/:id/git/commits/:sha/diff?path=         the patch of one file
 * GET  /api/projects/:id/git/health                          is the tracing well: webhook, head, inbox, closings (H4)
 * POST /api/projects/:id/git/sync                            read the repository again (github:write)
 *
 * The code itself, live from GitHub for every repository of the project (browse.ts): repos, branches, tree, blob,
 * history and compare.
 */

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function gitRefs(env: Env, tenantId: string, projectId: string, project: ProjectRow): Promise<Response> {
  const [refs, pulls, sync] = await Promise.all([
    env.DB.prepare("SELECT kind, name, sha, updated_at FROM git_refs WHERE tenant_id = ? AND project_id = ? ORDER BY kind, name")
      .bind(tenantId, projectId).all<{ kind: string; name: string; sha: string; updated_at: number }>(),
    env.DB.prepare("SELECT number, title, state, draft, head_ref, head_sha, base_ref, url FROM pull_requests WHERE tenant_id = ? AND project_id = ? AND state = 'open' ORDER BY number DESC LIMIT 100")
      .bind(tenantId, projectId).all<{ number: number; title: string; state: string; draft: number; head_ref: string | null; head_sha: string | null; base_ref: string | null; url: string | null }>(),
    env.DB.prepare("SELECT ref, done, commits, error, updated_at FROM git_sync_state WHERE tenant_id = ? AND project_id = ? ORDER BY ref")
      .bind(tenantId, projectId).all<{ ref: string; done: number; commits: number; error: string | null; updated_at: number }>(),
  ]);
  return json({
    repo: project.repo,
    defaultBranch: project.default_branch || "main",
    integration: project.write_mode === "dev-first" ? "dev" : project.default_branch || "main",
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

interface ProjectRow {
  repo: string | null;
  default_branch: string | null;
  write_mode: string | null;
}

export async function handleGit(request: Request, env: Env, caller: Caller, path: string, url: URL): Promise<Response | null> {
  const policy = path.match(/^\/api\/projects\/([a-z0-9-]{1,40})\/trace-policy$/);
  if (policy) return tracePolicy(request, env, caller, policy[1] ?? "");
  const match = path.match(/^\/api\/projects\/([a-z0-9-]{1,40})\/git\/(log|refs|sync|health|repos|branches|tree|blob|history|compare|commits\/([^/]{1,64})(\/diff)?)$/);
  if (!match) return null;
  const projectId = match[1] ?? "";
  const route = match[3] ? "commit" : match[2];
  const project = await env.DB.prepare("SELECT repo, default_branch, write_mode FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'")
    .bind(caller.tenantId, projectId).first<ProjectRow>();
  if (!project) return json({ error: "Projekt nicht gefunden" }, 404);
  if ((BROWSE_ROUTES as readonly string[]).includes(route ?? "")) {
    return request.method === "GET" ? handleBrowse(env, caller.tenantId, projectId, route as BrowseRoute, url) : json({ error: "Methode nicht erlaubt" }, 405);
  }
  if (route === "log" && request.method === "GET") {
    const page = await gitLog(env, caller.tenantId, projectId, url);
    return json(page.body, page.status);
  }
  if (route === "refs" && request.method === "GET") return gitRefs(env, caller.tenantId, projectId, project);
  if (route === "health" && request.method === "GET") {
    const health = await gitHealth(env, caller.tenantId, projectId);
    return health ? json(health) : json({ error: "Das Projekt hat kein Repository." }, 409);
  }
  if (route === "commit" && request.method === "GET") return handleCommit(env, caller.tenantId, projectId, project.repo, (match[3] ?? "").toLowerCase(), Boolean(match[4]), url);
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
