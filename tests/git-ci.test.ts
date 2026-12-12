import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { type CheckRun, ciStateOf, type CommitStatus, requiredChecksOf, requiredStateOf } from "../apps/api/src/trace/ci.ts";
import { ensureProjectKeys } from "../apps/api/src/trace/keys.ts";
import { checkTracePolicy, DEFAULT_TRACE_POLICY, parseTracePolicy } from "../apps/api/src/trace/policy.ts";
import { settleWaitingClosings } from "../apps/api/src/trace/settle.ts";
import { apiHarness, sign, WEBHOOK_SECRET } from "./_helpers/api-env.ts";
import { fakeGithub } from "./_helpers/fake-github.ts";

/**
 * Which CI decides a closing and when it is asked (ADR 0062, H3; plan 14.3): a new waiting closing asks GitHub at once,
 * the branch's required checks decide unless the project says all, and the cron's safety net asks after five minutes,
 * the least recently asked first.
 */
const REPO = "devUgur/uguroezdamar.com";
const OWNER = { "x-portal-scopes": "github:write" };
const fixture = <T>(name: string) => JSON.parse(readFileSync(resolve(import.meta.dirname, "fixtures/github", name), "utf8")) as T;

/** Real answers of GitHub for this repository: main requires "validate" from GitHub Actions (app 15368). */
const mainRules = fixture<{ rules: unknown[] }>("rules-branches-main.json").rules;
const mainBranch = fixture<{ branch: { protection: unknown } }>("branch-main.json").branch;
const realRuns = fixture<{ check_runs: CheckRun[] }>("check-runs-c314bd7.json").check_runs;
const realStatuses = fixture<{ statuses: CommitStatus[] }>("status-c314bd7.json").statuses;

afterEach(() => vi.unstubAllGlobals());

async function setup(integration: "dev" | "main" = "dev") {
  const gh = fakeGithub(REPO);
  const h = apiHarness({ AGENT_GH_WEBHOOK_SECRET: WEBHOOK_SECRET, AGENT_GITHUB_TOKEN: "token", INDEXER: { get: () => ({ start: async () => undefined }) } });
  await h.db.prepare("UPDATE projects SET repo = ?, default_branch = 'main', write_mode = ? WHERE id = 'uguroezdamar'").bind(REPO, integration === "dev" ? "dev-first" : "pr-only").run();
  await ensureProjectKeys(h.env, "owner");
  const env = h.env as unknown as Env;
  const ticket = async (title: string) => (await h.request("/api/tasks", { method: "POST", body: { title, projectId: "uguroezdamar" } })).body as { id: string; key: string };
  const hook = async (event: string, payload: Record<string, unknown>) => {
    const raw = JSON.stringify({ repository: { full_name: REPO }, sender: { login: "devUgur" }, ...payload });
    const response = await h.request("/webhooks/github", { raw, auth: false, method: "POST", headers: { "x-hub-signature-256": sign(raw, WEBHOOK_SECRET), "x-github-event": event, "x-github-delivery": crypto.randomUUID() } });
    expect(response.body).toMatchObject({ state: "processed" });
    return response;
  };
  const push = (branch: string, sha: string) => {
    gh.branches.set(branch, sha);
    return hook("push", { ref: `refs/heads/${branch}`, after: sha, commits: [{ id: sha }] });
  };
  const suite = (sha: string, status: string, conclusion: string | null) => hook("check_suite", { action: "completed", check_suite: { head_sha: sha, status, conclusion, latest_check_runs_count: 1 } });
  const status = async (id: string) => (await h.db.prepare("SELECT status FROM tasks WHERE id = ?").bind(id).first<{ status: string }>())?.status;
  const rule = (id: string) => h.db.prepare("SELECT state, checked_at FROM trace_rules WHERE task_id = ? AND rule = 'R5'").bind(id).first<{ state: string; checked_at: number | null }>();
  /** Moves a waiting closing back in time, as the database's clock decides what waited long enough. */
  const age = (id: string, seconds: number) => h.db.prepare("UPDATE trace_rules SET created_at = created_at - ? WHERE task_id = ?").bind(seconds, id).run();
  return { gh, h, env, ticket, hook, push, suite, status, rule, age };
}

describe("the CI a closing counts (ADR 0062, H3)", () => {
  it("reads the required checks from GitHub's real protection and rulesets", () => {
    const required = requiredChecksOf(mainBranch as never, mainRules as never);
    expect(required).toEqual([{ context: "validate", appId: 15368 }]);
    expect(requiredStateOf(required, realRuns, realStatuses)).toBe("success");
    // Red where it counts, green elsewhere: red.
    expect(requiredStateOf(required, realRuns.map((run) => (run.name === "validate" ? { ...run, conclusion: "failure" } : run)), realStatuses)).toBe("failure");
    // Not reported yet, or by another app of the same name: still waiting.
    expect(requiredStateOf(required, realRuns.filter((run) => run.name !== "validate"), realStatuses)).toBe("pending");
    expect(requiredStateOf(required, realRuns.map((run) => (run.name === "validate" ? { ...run, app: { id: 1 } } : run)), realStatuses)).toBe("pending");
    // A commit status counts by its context when the rule names no app (Vercel reports so).
    const vercel = requiredChecksOf({ protection: { required_status_checks: { contexts: ["Vercel – uguroezdamar-com"] } } }, null);
    expect(requiredStateOf(vercel, [], realStatuses)).toBe("success");
    expect(requiredStateOf(vercel, [], [{ context: "Vercel – uguroezdamar-com", state: "error" }])).toBe("failure");
    // Both sources together, the stricter rule for one context.
    expect(requiredChecksOf({ protection: { required_status_checks: { contexts: ["validate", "lint"] } } }, mainRules as never)).toEqual([{ context: "validate", appId: 15368 }, { context: "lint", appId: null }]);
  });

  it("keeps checks in the project's policy, required by default", async () => {
    expect(DEFAULT_TRACE_POLICY.checks).toBe("required");
    expect(parseTracePolicy('{"checks":"all","extra":1}')).toEqual({ ...DEFAULT_TRACE_POLICY, checks: "all" });
    expect(parseTracePolicy('{"checks":"some"}')).toEqual(DEFAULT_TRACE_POLICY);
    expect(checkTracePolicy({ checks: "some" }, DEFAULT_TRACE_POLICY)).toEqual({ error: "checks: required | all" });
    expect(checkTracePolicy({ checks: "all", extra: 1 }, DEFAULT_TRACE_POLICY)).toEqual({ ...DEFAULT_TRACE_POLICY, checks: "all" });
    const { h } = await setup();
    expect((await h.request("/api/projects/uguroezdamar/trace-policy", { method: "PUT", body: { checks: "all" }, headers: OWNER })).body).toMatchObject({ checks: "all" });
    expect((await h.request("/api/projects/uguroezdamar/trace-policy")).body).toMatchObject({ checks: "all" });
  });

  it("closes at the push when the CI finished before it reached us", async () => {
    const { gh, ticket, push, status, rule } = await setup();
    const login = await ticket("Login");
    const fix = gh.commit("fix", "Login\n\nCloses UGR-1");
    // check_suite came first (or got lost): the push alone has to see the green CI.
    gh.suites.set(fix, [{ status: "completed", conclusion: "success", latest_check_runs_count: 3 }, { status: "queued", conclusion: null, latest_check_runs_count: 0 }]);
    await push("dev", fix);
    expect(await status(login.id)).toBe("done");
    expect(await rule(login.id)).toMatchObject({ state: "applied" });
  });

  it("lets the required check decide and a red preview pass, unless the project counts all suites", async () => {
    const { gh, h, ticket, push, suite, status, rule } = await setup("main");
    gh.rulesets.set("main", mainRules);
    const first = await ticket("Erstes");
    const second = await ticket("Zweites");
    const one = gh.commit("one", "Erstes\n\nCloses UGR-1");
    // The push comes before the required check reports: waiting, though nothing is red.
    gh.suites.set(one, [{ status: "completed", conclusion: "failure", latest_check_runs_count: 1 }]);
    gh.runs.set(one, [{ name: "Vercel Preview Comments", status: "completed", conclusion: "failure", app: { id: 8329 } }]);
    await push("main", one);
    expect(await rule(first.id)).toMatchObject({ state: "pending" });
    // Actions reports while the preview stays red and another suite still runs: the required check closes it.
    gh.runs.set(one, [...(gh.runs.get(one) ?? []), { name: "validate", status: "completed", conclusion: "success", app: { id: 15368 } }]);
    gh.suites.set(one, [...(gh.suites.get(one) ?? []), { status: "in_progress", conclusion: null, latest_check_runs_count: 1 }]);
    await suite(one, "completed", "success");
    expect(await status(first.id)).toBe("done");

    // The same commit state with all suites counting: the red preview fails the closing.
    await h.request("/api/projects/uguroezdamar/trace-policy", { method: "PUT", body: { checks: "all" }, headers: OWNER });
    const two = gh.commit("two", "Zweites\n\nCloses UGR-2", [one]);
    gh.runs.set(two, [{ name: "validate", status: "completed", conclusion: "success", app: { id: 15368 } }, { name: "Vercel Preview Comments", status: "completed", conclusion: "failure", app: { id: 8329 } }]);
    gh.suites.set(two, [{ status: "completed", conclusion: "success", latest_check_runs_count: 1 }, { status: "completed", conclusion: "failure", latest_check_runs_count: 1 }]);
    await push("main", two);
    expect(await rule(second.id)).toMatchObject({ state: "failed" });
    expect(await status(second.id)).not.toBe("done");
  });

  it("waits when the required checks cannot be read, instead of letting a red preview fail the closing", async () => {
    const { gh, env, ticket, push, status, rule, age } = await setup();
    const login = await ticket("Login");
    gh.protection.set("dev", { enabled: true, required_status_checks: { checks: [{ context: "validate", app_id: -1 }], contexts: ["validate"] } });
    const fix = gh.commit("fix", "Login\n\nCloses UGR-1");
    gh.suites.set(fix, [{ status: "completed", conclusion: "failure", latest_check_runs_count: 1 }]);
    gh.runs.set(fix, [{ name: "Vercel Preview", status: "completed", conclusion: "failure", app: { id: 8329 } }, { name: "validate", status: "completed", conclusion: "success", app: { id: 15368 } }]);
    gh.failing.add("/rules/branches/");
    await push("dev", fix);
    expect((await rule(login.id))?.state).toBe("pending");
    // Readable again: "validate" from any app (-1) is green, the red preview does not count.
    gh.failing.clear();
    await age(login.id, 600);
    expect(await settleWaitingClosings(env)).toBe(1);
    expect(await status(login.id)).toBe("done");
  });

  it("closes when GitHub refuses rulesets for good (a private repository on a free plan), and lets a superseded run not count", async () => {
    const { gh, env, ticket, push, status, rule, age } = await setup();
    const login = await ticket("Login");
    const fix = gh.commit("fix", "Login\n\nCloses UGR-1");
    // As video-studio answered: apps that never run anything, one green run, and runs cancelled by the newer one.
    gh.suites.set(fix, [
      { status: "queued", conclusion: null, latest_check_runs_count: 0 },
      { status: "completed", conclusion: "success", latest_check_runs_count: 4 },
      { status: "completed", conclusion: "cancelled", latest_check_runs_count: 4 },
    ]);
    gh.refused.add("/rules/branches/");
    await push("dev", fix);
    expect((await rule(login.id))?.state).toBe("applied");
    expect(await status(login.id)).toBe("done");

    // Cancelled alone says nothing good about the commit: red, and asked again.
    expect(ciStateOf([{ status: "completed", conclusion: "cancelled", latest_check_runs_count: 2 }])).toBe("failure");
    expect(ciStateOf([{ status: "completed", conclusion: "cancelled", latest_check_runs_count: 2 }, { status: "in_progress", conclusion: null, latest_check_runs_count: 2 }])).toBe("pending");

  });

  it("asks a red closing again for a day, and a closing of a gone project holds up none", async () => {
    const { gh, h, env, ticket, push, status, rule, age } = await setup();
    const login = await ticket("Login");
    const other = await ticket("Anderes");
    const fix = gh.commit("fix", "Login\n\nCloses UGR-1");
    gh.suites.set(fix, [{ status: "completed", conclusion: "failure", latest_check_runs_count: 1 }]);
    await push("dev", fix);
    expect((await rule(login.id))?.state).toBe("failed");
    // A closing of a project that is no longer there, older than everything else.
    await h.db.prepare("INSERT INTO trace_rules (tenant_id, task_id, project_id, rule, ref, ci_sha, state, created_at) VALUES ('owner', ?, 'gone', 'R5', 'x', ?, 'pending', unixepoch() - 7200)")
      .bind(other.id, "e".repeat(40)).run();
    await age(login.id, 600);
    // The rerun went green, its webhook was lost.
    gh.suites.set(fix, [{ status: "completed", conclusion: "success", latest_check_runs_count: 1 }]);
    expect(await settleWaitingClosings(env, 1)).toBe(0);
    expect(await h.db.prepare("SELECT checked_at FROM trace_rules WHERE project_id = 'gone'").first<{ checked_at: number | null }>()).toMatchObject({ checked_at: expect.any(Number) });
    expect(await settleWaitingClosings(env, 1)).toBe(1);
    expect(await status(login.id)).toBe("done");
    // After a day a red closing is left to the webhook.
    const late = gh.commit("late", "Später\n\nCloses UGR-2", [fix]);
    gh.suites.set(late, [{ status: "completed", conclusion: "failure", latest_check_runs_count: 1 }]);
    await push("dev", late);
    await age(other.id, 2 * 86_400);
    gh.suites.set(late, [{ status: "completed", conclusion: "success", latest_check_runs_count: 1 }]);
    await h.db.prepare("DELETE FROM trace_rules WHERE project_id = 'gone'").run();
    expect(await settleWaitingClosings(env)).toBe(0);
    expect(await status(other.id)).not.toBe("done");
  });

  it("settles in the cron after five minutes, the least recently asked first", async () => {
    const { gh, env, ticket, push, status, rule, age } = await setup();
    const quiet = await ticket("Ohne Meldung");
    const stuck = await ticket("Hängt");
    const loud = await ticket("Mit CI");
    // A required check that never reports keeps one closing waiting for good.
    const never = gh.commit("never", "Hängt\n\nCloses UGR-2");
    gh.suites.set(never, [{ status: "in_progress", conclusion: null, latest_check_runs_count: 1 }]);
    await push("dev", never);
    const silent = gh.commit("silent", "Ohne Meldung\n\nCloses UGR-1", [never]);
    await push("dev", silent);
    const green = gh.commit("green", "Mit CI\n\nCloses UGR-3", [silent]);
    gh.suites.set(green, [{ status: "in_progress", conclusion: null, latest_check_runs_count: 1 }]);
    await push("dev", green);
    expect([await rule(quiet.id), await rule(stuck.id), await rule(loud.id)].map((row) => row?.state)).toEqual(["pending", "pending", "pending"]);

    // Under five minutes nothing is asked.
    await Promise.all([age(quiet.id, 240), age(stuck.id, 600), age(loud.id, 240)]);
    expect(await settleWaitingClosings(env, 1)).toBe(0);
    expect((await rule(stuck.id))?.checked_at).not.toBeNull();
    // One commit a tick: the stuck one was asked last time, so the others come first.
    await Promise.all([age(quiet.id, 130), age(loud.id, 120)]);
    gh.suites.set(green, [{ status: "completed", conclusion: "success", latest_check_runs_count: 1 }]);
    expect(await settleWaitingClosings(env, 1)).toBe(1);
    expect(await status(quiet.id)).toBe("done");
    expect(await settleWaitingClosings(env, 1)).toBe(1);
    expect(await status(loud.id)).toBe("done");
    expect(await status(stuck.id)).not.toBe("done");
  });
});
