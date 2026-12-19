import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { ensureProjectKeys } from "../apps/api/src/trace/keys.ts";
import { DEFAULT_TRACE_POLICY, parseTracePolicy } from "../apps/api/src/trace/policy.ts";
import { settleWaitingClosings } from "../apps/api/src/trace/settle.ts";
import { transitionTask } from "../apps/api/src/work/transition.ts";
import { apiHarness, sign, WEBHOOK_SECRET } from "./_helpers/api-env.ts";
import { fakeGithub } from "./_helpers/fake-github.ts";

const REPO = "devUgur/uguroezdamar.com";
const OWNER = "owner";

afterEach(() => vi.unstubAllGlobals());

async function setup() {
  const gh = fakeGithub(REPO);
  const h = apiHarness({ AGENT_GH_WEBHOOK_SECRET: WEBHOOK_SECRET, AGENT_GITHUB_TOKEN: "token", INDEXER: { get: () => ({ start: async () => undefined }) } });
  await h.db.prepare("UPDATE projects SET repo = ?, default_branch = 'main', write_mode = 'dev-first' WHERE id = 'uguroezdamar'").bind(REPO).run();
  await ensureProjectKeys(h.env, OWNER);
  const env = h.env as unknown as Env;
  const ticket = async (title: string) => (await h.request("/api/tasks", { method: "POST", body: { title, projectId: "uguroezdamar" } })).body as { id: string; key: string };
  const hook = async (event: string, payload: Record<string, unknown>) => {
    const raw = JSON.stringify({ repository: { full_name: REPO }, sender: { login: "devUgur" }, ...payload });
    const response = await h.request("/webhooks/github", { raw, auth: false, method: "POST", headers: { "x-hub-signature-256": sign(raw, WEBHOOK_SECRET), "x-github-event": event, "x-github-delivery": crypto.randomUUID() } });
    expect(response.status).toBe(202);
    return response;
  };
  const push = (branch: string, ...shas: string[]) => {
    gh.branches.set(branch, shas.at(-1) ?? "");
    return hook("push", { ref: `refs/heads/${branch}`, after: shas.at(-1), commits: shas.map((id) => ({ id })) });
  };
  let clock = 0;
  const pull = (action: string, fields: Record<string, unknown>) => {
    clock += 1;
    return hook("pull_request", {
      action,
      pull_request: { state: "open", draft: false, merged: false, user: { login: "devUgur" }, updated_at: `2026-11-02T10:00:${String(clock).padStart(2, "0")}Z`, ...fields },
    });
  };
  const ci = (sha: string, conclusion: "success" | "failure") => {
    // Like GitHub: besides the CI, an installed app that never runs anything leaves a queued suite without runs.
    gh.suites.set(sha, [{ status: "completed", conclusion, latest_check_runs_count: 1 }, { status: "queued", conclusion: null, latest_check_runs_count: 0 }]);
    return hook("check_suite", { action: "completed", check_suite: { head_sha: sha, status: "completed", conclusion } });
  };
  const one = <T = Record<string, unknown>>(sql: string, ...binds: unknown[]) => h.db.prepare(sql).bind(...binds).first<T>();
  const rows = async <T = Record<string, unknown>>(sql: string, ...binds: unknown[]) => (await h.db.prepare(sql).bind(...binds).all<T>()).results;
  const status = async (id: string) => (await one<{ status: string }>("SELECT status FROM tasks WHERE id = ?", id))?.status;
  const moves = (id: string) => rows<{ from_status: string; to_status: string; source: string; actor: string | null; reason: string | null }>(
    "SELECT from_status, to_status, source, actor, reason FROM task_transitions WHERE task_id = ? ORDER BY id", id,
  );
  const rules = (id: string) => rows<{ rule: string; state: string }>("SELECT rule, state FROM trace_rules WHERE task_id = ? ORDER BY created_at, rule", id);
  return { gh, h, env, one, ticket, hook, push, pull, ci, status, moves, rules };
}

describe("the project's trace policy (ADR 0062, N5)", () => {
  it("falls back to the defaults and lets only the owner change it", async () => {
    expect(parseTracePolicy(null)).toEqual(DEFAULT_TRACE_POLICY);
    expect(parseTracePolicy('{"closeOn":"merge","startOn":"nonsense"')).toEqual(DEFAULT_TRACE_POLICY);
    expect(parseTracePolicy('{"closeOn":"merge","startOn":"nonsense"}')).toEqual({ ...DEFAULT_TRACE_POLICY, closeOn: "merge" });
    const { h } = await setup();
    expect((await h.request("/api/projects/uguroezdamar/trace-policy")).body).toEqual(DEFAULT_TRACE_POLICY);
    expect((await h.request("/api/projects/uguroezdamar/trace-policy", { method: "PUT", body: { closeOn: "merge" } })).status).toBe(403);
    const owner = { "x-portal-scopes": "github:write" };
    expect((await h.request("/api/projects/uguroezdamar/trace-policy", { method: "PUT", body: { closeOn: "always" }, headers: owner })).status).toBe(400);
    const changed = await h.request("/api/projects/uguroezdamar/trace-policy", { method: "PUT", body: { closeOn: "merge" }, headers: owner });
    expect(changed.body).toEqual({ ...DEFAULT_TRACE_POLICY, closeOn: "merge" });
    expect((await h.request("/api/projects/uguroezdamar/trace-policy")).body).toMatchObject({ closeOn: "merge" });
    expect((await h.request("/api/projects/nope/trace-policy")).status).toBe(404);
  });
});

describe("tickets moved by Git (ADR 0062, N5)", () => {
  it("starts, reviews and finishes a ticket along its branch, pull request and green CI, and takes it back on a revert", async () => {
    const { gh, one, ticket, push, pull, ci, status, moves, rules } = await setup();
    const login = await ticket("Login");
    expect(login.key).toBe("UGR-1");

    // R1: the branch is pushed. A second delivery of the same push changes nothing.
    const work = gh.commit("work", "Login reparieren\n\nRefs: UGR-1");
    await push("agent/UGR-1-login", work);
    expect(await status(login.id)).toBe("in_progress");
    await push("agent/UGR-1-login", work);
    expect(await moves(login.id)).toEqual([{ from_status: "backlog", to_status: "in_progress", source: "git", actor: "devUgur", reason: "R1: Branch agent/UGR-1-login" }]);

    // A draft is no review yet; R2 when it is ready.
    const fields = { number: 12, title: "UGR-1: Login", body: "Closes UGR-1", head: { ref: "agent/UGR-1-login", sha: work }, base: { ref: "dev" } };
    await pull("opened", { ...fields, draft: true });
    expect(await status(login.id)).toBe("in_progress");
    await pull("ready_for_review", fields);
    expect(await status(login.id)).toBe("review");

    // R4: merged into dev, but done only once CI on the merge commit is green.
    const merge = gh.commit("merge", "UGR-1: Login (#12)", [work]);
    await pull("closed", { ...fields, state: "closed", merged: true, merged_at: "2026-11-02T11:00:00Z", merge_commit_sha: merge, merged_by: { login: "devUgur" } });
    expect(await status(login.id)).toBe("review");
    expect(await one("SELECT state FROM work_links WHERE task_id = ? AND kind = 'pull_request' AND action = 'close'", login.id)).toEqual({ state: "pending" });
    await ci(merge, "success");
    expect(await status(login.id)).toBe("done");
    const done = await one<{ completion_note: string; completed_by: string }>("SELECT completion_note, completed_by FROM tasks WHERE id = ?", login.id);
    expect(done).toEqual({ completion_note: `Gemergt von @devUgur in #12 (${merge.slice(0, 7)}), CI grün`, completed_by: "@devUgur" });
    expect(await one("SELECT state FROM work_links WHERE task_id = ? AND kind = 'pull_request' AND action = 'close'", login.id)).toEqual({ state: "applied" });
    // A second green run closes nothing twice.
    await ci(merge, "success");
    expect((await moves(login.id)).filter((move) => move.to_status === "done")).toHaveLength(1);

    // R7: the merge is reverted on dev.
    const revert = gh.commit("revert", `Revert "UGR-1: Login (#12)"\n\nThis reverts commit ${merge}.`, [merge]);
    await push("dev", revert);
    expect(await status(login.id)).toBe("backlog");
    expect((await moves(login.id)).at(-1)).toMatchObject({ from_status: "done", to_status: "backlog", reason: `R7: zurückgenommen in ${revert.slice(0, 7)}` });
    expect((await rules(login.id)).map((rule) => `${rule.rule}:${rule.state}`)).toEqual(expect.arrayContaining(["R1:applied", "R2:applied", "R4:applied", "R7:applied"]));
  });

  it("waits on red CI for a direct push to dev and closes on the next green run", async () => {
    const { gh, one, ticket, push, ci, status, rules } = await setup();
    await ticket("Login");
    const rand = await ticket("Rand");
    const fix = gh.commit("fix", "Rand korrigieren\n\nCloses UGR-2");
    await push("dev", fix);
    // The commit names the ticket: work started (R1); closing waits for CI (R5).
    expect(await status(rand.id)).toBe("in_progress");
    expect(await rules(rand.id)).toEqual([{ rule: "R1", state: "applied" }, { rule: "R5", state: "pending" }]);
    await ci(fix, "failure");
    expect(await status(rand.id)).toBe("in_progress");
    expect((await rules(rand.id)).find((rule) => rule.rule === "R5")?.state).toBe("failed");
    await ci(fix, "success");
    expect(await status(rand.id)).toBe("done");
    expect(await one("SELECT completion_note FROM tasks WHERE id = ?", rand.id)).toEqual({ completion_note: `Direkt auf dev in ${fix.slice(0, 7)} von @devUgur, CI grün` });
  });

  it("closes at once when the project does not wait for CI, and never when it does not close from Git", async () => {
    const { gh, h, ticket, push, status } = await setup();
    const owner = { "x-portal-scopes": "github:write" };
    const one = await ticket("Eins");
    const two = await ticket("Zwei");
    await h.request("/api/projects/uguroezdamar/trace-policy", { method: "PUT", body: { closeOn: "merge", startOn: "off" }, headers: owner });
    await push("dev", gh.commit("one", "Eins\n\nFixes UGR-1"));
    expect(await status(one.id)).toBe("done");
    await h.request("/api/projects/uguroezdamar/trace-policy", { method: "PUT", body: { closeOn: "off" }, headers: owner });
    await push("dev", gh.commit("two", "Zwei\n\nFixes UGR-2"));
    expect(await status(two.id)).toBe("backlog");
  });

  it("sends a ticket back to work when its pull request closes unmerged, unless another one is open", async () => {
    const { gh, env, ticket, pull, status } = await setup();
    const login = await ticket("Login");
    await transitionTask(env, { tenantId: OWNER, taskId: login.id, from: ["backlog"], to: "ready", source: "owner" });
    await transitionTask(env, { tenantId: OWNER, taskId: login.id, from: ["ready"], to: "in_progress", source: "workflow" });
    const head = gh.commit("head", "Login");
    const first = { number: 3, title: "UGR-1: Login", body: "", head: { ref: "agent/UGR-1-login", sha: head }, base: { ref: "dev" } };
    const second = { ...first, number: 4, title: "UGR-1: Login, zweiter Versuch" };
    await pull("opened", first);
    await pull("opened", second);
    expect(await status(login.id)).toBe("review");
    await pull("closed", { ...first, state: "closed" });
    expect(await status(login.id)).toBe("review");
    await pull("closed", { ...second, state: "closed" });
    expect(await status(login.id)).toBe("in_progress");
    // Reopened: a new change of the pull request, so R2 acts again.
    await pull("reopened", second);
    expect(await status(login.id)).toBe("review");
  });

  it("moves nothing for a bot's push or pull request on a ticket a flow worked on: an echo of the flow, also after it ended", async () => {
    const { gh, h, hook, ticket, status, moves } = await setup();
    const aside = await ticket("Zurückgelegt");
    await h.db.prepare("INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES ('wrAside', 'owner', ?, 'uguroezdamar', 'delivery', 'cancelled', 'implement', 'test')").bind(aside.id).run();
    const bot = { sender: { login: "uguroezdamar-agents-dev[bot]" } };
    const work = gh.commit("late", "Pfade\n\nRefs: UGR-1");
    gh.branches.set("agent/UGR-1-zuruckgelegt", work);
    await hook("push", { ref: "refs/heads/agent/UGR-1-zuruckgelegt", after: work, commits: [{ id: work }], ...bot });
    expect(await status(aside.id)).toBe("backlog");
    await hook("pull_request", { action: "opened", pull_request: { number: 40, title: "UGR-1: Pfade", body: "Refs UGR-1", state: "open", draft: false, merged: false, user: { login: "devUgur" }, updated_at: "2026-12-08T08:25:29Z", head: { ref: "agent/UGR-1-zuruckgelegt", sha: work }, base: { ref: "dev" } }, ...bot });
    expect(await status(aside.id)).toBe("backlog");
    expect(await moves(aside.id)).toEqual([]);
  });

  it("leaves blocked tickets, epics and a release into main alone", async () => {
    const { gh, h, env, ticket, push, pull, ci, status } = await setup();
    const blocked = await ticket("Blockiert");
    const epic = await ticket("Großes Thema");
    const shipped = await ticket("Ausgeliefert");
    await transitionTask(env, { tenantId: OWNER, taskId: blocked.id, from: ["backlog"], to: "blocked", source: "owner" });
    await h.db.prepare("UPDATE tasks SET kind = 'epic' WHERE id = ?").bind(epic.id).run();
    await push("dev", gh.commit("all", "Alles\n\nCloses UGR-1, UGR-2"));
    await ci(gh.sha("all"), "success");
    expect(await status(blocked.id)).toBe("blocked");
    expect(await status(epic.id)).toBe("backlog");

    // A merge into main ships what dev holds; it finishes nothing.
    const release = gh.commit("release", "Release");
    await pull("closed", { number: 30, title: "Release", body: "Closes UGR-3", state: "closed", merged: true, merge_commit_sha: release, head: { ref: "dev", sha: release }, base: { ref: "main" } });
    await ci(release, "success");
    expect(await status(shipped.id)).toBe("backlog");
  });

  it("settles a closing whose CI never reports, in the cron", async () => {
    const { gh, env, ticket, pull, status } = await setup();
    const login = await ticket("Login");
    const merge = gh.commit("merge", "UGR-1: Login (#5)");
    await pull("closed", { number: 5, title: "UGR-1: Login", body: "Closes UGR-1", state: "closed", merged: true, merge_commit_sha: merge, merged_by: { login: "devUgur" }, head: { ref: "agent/UGR-1-login", sha: merge }, base: { ref: "dev" } });
    expect(await status(login.id)).toBe("backlog");
    // Nothing waits long enough yet.
    expect(await settleWaitingClosings(env)).toBe(0);
    // A repository without any check suite: the merge alone closes.
    expect(await settleWaitingClosings(env, 10, -1)).toBe(1);
    expect(await status(login.id)).toBe("done");
  });
});
