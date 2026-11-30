import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { freshBranch, stepFinished } from "../apps/api/src/workflow/engine.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Found in the proof run of 30.11.2026: pull request #9 passed QA, but its branch was older than a merge into main
 * and GitHub refused it with a conflict. The ticket then waited for Ugur. Now it goes back to implementation on a
 * fresh branch from the current target, the old pull request is closed, and after the rework limit Ugur decides.
 */
afterEach(() => vi.unstubAllGlobals());

const HEAD = "5885f9994521de09bbf6d85d5d50513a3a6b8092";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function setup(mergeableState = "dirty") {
  const chats: string[] = [];
  const agents = { get: () => ({ chat: async (input: { text: string }) => { chats.push(input.text); return { accepted: true }; }, stop: async () => undefined }) };
  const h = apiHarness({ AGENTS: agents, AGENT_GITHUB_TOKEN: "test-token" });
  const calls: { method: string; url: string; body?: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: init?.body ? String(init.body) : undefined });
    if (url.includes("/pulls?state=open")) return json([{ number: 9, head: { sha: HEAD, ref: "agent/readme-entwicklung" }, base: { ref: "main" } }]);
    if (url.includes("/pulls/9/files")) return json([{ filename: "README.md" }]);
    if (url.endsWith("/pulls/9/merge")) return json({ message: "Pull Request has merge conflicts" }, 405);
    if (url.endsWith("/pulls/9") && method === "GET") return json({ mergeable_state: mergeableState });
    if (url.endsWith("/pulls/9") && method === "PATCH") return json({});
    if (url.includes("/issues/")) return json({});
    return json({ message: "Not Found" }, 404);
  }));
  return { ...h, calls, chats };
}

type Harness = ReturnType<typeof setup>;

const openStep = (h: Harness) =>
  h.db.prepare("SELECT step, thread_id, attempt FROM workflow_steps WHERE status IN ('running', 'waiting_approval') ORDER BY started_at DESC, rowid DESC").first<{ step: string; thread_id: string; attempt: number }>();

/** One round: the implementation ends with a pull request and a green run of its head, then QA passes. */
async function implementAndPass(h: Harness, branch: string) {
  const implement = (await openStep(h))!;
  await h.db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES (?, 'owner', 'developer', ?, 'repo_open_pull_request', ?, 'approved')")
    .bind(crypto.randomUUID(), implement.thread_id, JSON.stringify({ args: { branch } })).run();
  await h.db.prepare("INSERT INTO events (tenant_id, thread_id, type, data) VALUES ('owner', ?, 'code_verified', ?)").bind(implement.thread_id, JSON.stringify({ way: "node", state: "passed", ref: branch, commit: HEAD })).run();
  await stepFinished(h.env as Env, { tenantId: "owner", threadId: implement.thread_id, outcome: "done", output: "PR offen\nÜbergabe:\n- PR" });
  const qa = (await openStep(h))!;
  await h.db.prepare("UPDATE task_reviews SET status = 'completed', verdict = 'pass', summary = 'ok' WHERE thread_id = ?").bind(qa.thread_id).run();
  await stepFinished(h.env as Env, { tenantId: "owner", threadId: qa.thread_id, outcome: "done", output: "{\"verdict\":\"pass\"}" });
}

async function start(h: Harness) {
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES ('mnp', 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only')").run();
  await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'mnp', 'max')").run();
  const created = (await h.request("/api/tasks", { method: "POST", body: { title: "README erweitern", projectId: "mnp", acceptanceCriteria: "- README beschreibt das Projekt" } })).body as { id: string };
  await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
  await h.request(`/api/tasks/${created.id}/delivery`, { method: "POST" });
  return created.id;
}

const runOf = (h: Harness, taskId: string) => h.db.prepare("SELECT status, step, rework, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ status: string; step: string; rework: number; note: string | null }>();

describe("a pull request that conflicts with its target", () => {
  it("sends the ticket back to implementation on a fresh branch and closes the old pull request", async () => {
    const h = setup();
    const taskId = await start(h);
    await implementAndPass(h, "agent/readme-entwicklung");

    expect(await runOf(h, taskId)).toMatchObject({ status: "running", step: "implement", rework: 1 });
    expect(await openStep(h)).toMatchObject({ step: "implement", attempt: 2 });
    const prompt = h.chats.at(-1) ?? "";
    expect(prompt).toContain("Konflikt mit main");
    expect(prompt).toContain("agent/readme-entwicklung-r2");
    expect(prompt).not.toContain("Arbeite auf diesem Branch weiter");
    expect((await h.db.prepare("SELECT status FROM tasks WHERE id = ?").bind(taskId).first())?.status).toBe("in_progress");
    const closed = h.calls.find((call) => call.method === "PATCH" && call.url.endsWith("/pulls/9"));
    expect(JSON.parse(closed?.body ?? "{}")).toEqual({ state: "closed" });
    expect(h.calls.some((call) => call.method === "POST" && call.url.endsWith("/issues/9/comments"))).toBe(true);
  });

  it("hands the ticket to Ugur after the rework limit instead of looping", async () => {
    const h = setup();
    const taskId = await start(h);
    await implementAndPass(h, "agent/readme-entwicklung");
    await implementAndPass(h, "agent/readme-entwicklung-r2");
    expect(await runOf(h, taskId)).toMatchObject({ status: "running", rework: 2 });
    await implementAndPass(h, "agent/readme-entwicklung-r3");
    const run = await runOf(h, taskId);
    expect(run).toMatchObject({ status: "awaiting_acceptance", rework: 2 });
    expect(run?.note).toContain("merge conflicts");
    expect(h.calls.filter((call) => call.method === "PATCH" && call.url.endsWith("/pulls/9"))).toHaveLength(2);
  });

  it("keeps waiting for Ugur when GitHub refuses the merge for another reason", async () => {
    // 405 is also the answer for a failing required check; without a confirmed conflict nothing is closed or redone.
    const h = setup("blocked");
    const taskId = await start(h);
    await implementAndPass(h, "agent/readme-entwicklung");
    expect(await runOf(h, taskId)).toMatchObject({ status: "awaiting_acceptance", rework: 0 });
    expect(h.calls.some((call) => call.method === "PATCH" && call.url.endsWith("/pulls/9"))).toBe(false);
  });
});

describe("the name of a fresh branch", () => {
  it("appends the round once and stays within the length of a branch name", () => {
    expect(freshBranch("agent/readme-entwicklung", 2)).toBe("agent/readme-entwicklung-r2");
    expect(freshBranch("agent/readme-entwicklung-r2", 3)).toBe("agent/readme-entwicklung-r3");
    expect(freshBranch(`agent/${"x".repeat(90)}`, 2).length).toBeLessThanOrEqual(80);
  });
});
