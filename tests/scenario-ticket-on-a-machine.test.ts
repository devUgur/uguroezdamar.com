import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { localImplementationFinished, localImplementationLost, localImplementationProgress, reconcileLocalImplementation } from "../apps/api/src/nodes/implement.ts";
import type { ImplementJob } from "../apps/api/src/nodes/port.ts";
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { apiHarness, aroundTheClock } from "./_helpers/api-env.ts";

/**
 * The proof run as a test (office master plan, S1): one ticket from "ready" to the merged pull request, implemented
 * on the owner's machine, with a simulated machine and a simulated GitHub. It runs in seconds, so the path is proven
 * before anyone watches it on dev. The second half covers what the live run of 30.11.2026 showed: a machine that
 * loses its job must give the ticket back at once, not after the silence limit.
 */
afterEach(() => vi.unstubAllGlobals());

const NODE = "d6fd9abe-5902-40bc-a333-d2176ffbb709";
const BASE = "b".repeat(40);
const COMMIT = "c".repeat(40);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function setup() {
  const chats: { agentId: string; text: string }[] = [];
  const dispatched: ImplementJob[] = [];
  const agents = { get: () => ({ chat: async (input: { agentId: string; text: string }) => { chats.push({ agentId: input.agentId, text: input.text }); return { accepted: true }; }, resume: async () => ({ accepted: true }), stop: async () => undefined }) };
  const sessions = { get: () => ({ dispatch: async (job: ImplementJob) => { dispatched.push(job); return true; }, run: async () => null, fetch: async () => new Response(null), revoke: async () => undefined }) };
  const h = apiHarness({ AGENTS: agents, NODE_SESSIONS: sessions, AGENT_GITHUB_TOKEN: "test-token" });
  const github: { method: string; url: string }[] = [];
  let pullOpen = false;
  const created = new Set<string>();
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    github.push({ method, url });
    if (url.includes("/git/ref/heads/main")) return json({ object: { sha: BASE } });
    if (url.includes("/git/ref/heads/agent/")) return [...created].some((branch) => url.endsWith(`/git/ref/heads/${branch}`)) ? json({ object: { sha: "c".repeat(40) } }) : json({ message: "Not Found" }, 404);
    if (url.includes("/compare/")) return json({ ahead_by: 0 });
    if (url.endsWith("/git/refs") && method === "POST") {
      created.add(String(JSON.parse(String(init?.body)).ref).replace("refs/heads/", ""));
      return json({});
    }
    if (url.includes(`/git/commits/${BASE}`)) return json({ tree: { sha: "t1" } });
    if (url.endsWith("/git/trees")) return json({ sha: "t2" });
    if (url.endsWith("/git/commits") && method === "POST") return json({ sha: COMMIT, html_url: "https://github.com/x" });
    if (url.includes("/git/refs/heads/agent/") && method === "PATCH") return json({});
    if (url.includes("/pulls?state=open")) return json(pullOpen ? [{ number: 9, html_url: "https://github.com/pr/9", head: { sha: COMMIT, ref: "agent/readme" }, base: { ref: "main" } }] : []);
    if (url.endsWith("/pulls") && method === "POST") { pullOpen = true; return json({ number: 9, html_url: "https://github.com/pr/9" }); }
    if (url.includes("/pulls/9/files")) return json([{ filename: "README.md" }]);
    if (url.endsWith("/pulls/9/merge")) return json({ sha: "e".repeat(40), merged: true });
    if (url.includes("/issues/")) return json({});
    return json({ message: "Not Found" }, 404);
  }));
  return { ...h, chats, dispatched, github };
}

type Harness = ReturnType<typeof setup>;

async function readyTicket(h: Harness) {
  await aroundTheClock(h);
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES ('mnp', 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only')").run();
  await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'mnp', 'max')").run();
  await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'Rechner', 'h', unixepoch() + 600, 'test')").run();
  await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at, active_session_id) VALUES (?, 'owner', 'e1', 'Rechner', 'k', 'online', ?, unixepoch(), 's1')")
    .bind(NODE, JSON.stringify({ containers: { available: true }, coders: ["claude"] })).run();
  const created = (await h.request("/api/tasks", { method: "POST", body: { title: "README erweitern", description: "Projektbeschreibung", projectId: "mnp", acceptanceCriteria: "- README beschreibt das Projekt" } })).body as { id: string };
  await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
  expect((await h.request(`/api/tasks/${created.id}/delivery`, { method: "POST" })).status).toBe(202);
  return created.id;
}

const openStep = (h: Harness) =>
  h.db.prepare("SELECT step, thread_id, attempt FROM workflow_steps WHERE status IN ('running', 'waiting_approval') ORDER BY started_at DESC, rowid DESC").first<{ step: string; thread_id: string; attempt: number }>();
const runOf = (h: Harness, taskId: string) => h.db.prepare("SELECT status, step, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ status: string; step: string; note: string | null }>();
const phases = async (h: Harness) =>
  (await h.db.prepare("SELECT data FROM events WHERE type = 'local_implementation' ORDER BY id").all<{ data: string }>()).results.map((row) => {
    const data = JSON.parse(row.data) as { phase: string; step?: string };
    return data.step ? `${data.phase}:${data.step}` : data.phase;
  });
/** What the office shows of the running step (GET /api/deliveries). */
const shownProgress = async (h: Harness) => {
  const [delivery] = (await h.request("/api/deliveries")).body as { steps: { status: string; startedAt: number; progress: { machine: string | null; phase: string } | null }[] }[];
  const running = delivery!.steps.filter((step) => step.status === "running");
  expect(running).toHaveLength(1);
  expect(Math.abs(running[0]!.startedAt - Date.now())).toBeLessThan(600_000);
  return running[0]!.progress;
};
const green = (id: string) => ({
  id,
  ok: true,
  summary: "README erweitert.\nÜbergabe:\n- fertig",
  files: [{ path: "README.md", content: "# Projekt\n" }],
  verify: { state: "passed" as const, steps: [{ name: "check", command: "npm run check", exitCode: 0, durationMs: 900, output: "ok", truncated: false }] },
  durationMs: 60_000,
});

describe("a ticket on the owner's machine", () => {
  it("goes from ready to the merged pull request without the owner and without the cloud developer", async () => {
    const h = setup();
    const taskId = await readyTicket(h);

    // The machine gets the job and says where it is.
    expect(h.dispatched).toHaveLength(1);
    const job = h.dispatched[0]!;
    expect(await shownProgress(h)).toMatchObject({ machine: "Rechner", phase: "started" });
    for (const phase of ["source", "coding", "verify"]) {
      expect(await localImplementationProgress(h.env, "owner", NODE, { id: job.id, phase })).toBe(true);
      expect(await shownProgress(h)).toMatchObject({ machine: "Rechner", phase });
    }
    expect(await localImplementationProgress(h.env, "owner", NODE, { id: job.id, phase: "rm -rf" })).toBe(false);
    expect(await localImplementationProgress(h.env, "owner", "another-node", { id: job.id, phase: "coding" })).toBe(false);

    // Its result becomes a commit, a pull request and the evidence; QA starts.
    await localImplementationFinished(h.env, "owner", NODE, green(job.id));
    const qa = (await openStep(h))!;
    expect(qa.step).toBe("qa");
    expect(await shownProgress(h)).toBeNull();
    expect(h.chats.every((chat) => chat.agentId !== "developer")).toBe(true);

    // QA passes: the platform merges and closes the ticket.
    await h.db.prepare("UPDATE task_reviews SET status = 'completed', verdict = 'pass', summary = 'ok' WHERE thread_id = ?").bind(qa.thread_id).run();
    await stepFinished(h.env as Env, { tenantId: "owner", threadId: qa.thread_id, outcome: "done", output: "{\"verdict\":\"pass\"}" });
    expect(h.github.some((call) => call.method === "PUT" && call.url.endsWith("/pulls/9/merge"))).toBe(true);
    expect(await runOf(h, taskId)).toMatchObject({ status: "done" });
    expect((await h.db.prepare("SELECT status FROM tasks WHERE id = ?").bind(taskId).first())?.status).toBe("done");
    expect(await phases(h)).toEqual(["started", "progress:source", "progress:coding", "progress:verify", "committed"]);
  });
});

describe("a machine that loses its job", () => {
  it("is left alone while it reports the job it was given", async () => {
    const h = setup();
    await readyTicket(h);
    expect(await reconcileLocalImplementation(h.env, "owner", NODE, h.dispatched[0]!.id)).toBe(false);
    expect(await openStep(h)).toMatchObject({ step: "implement", attempt: 1 });
    expect(h.dispatched).toHaveLength(1);
  });

  it("gives the ticket back at once when it reconnects without the job, and its late answer changes nothing", async () => {
    const h = setup();
    const taskId = await readyTicket(h);
    const first = h.dispatched[0]!;

    expect(await reconcileLocalImplementation(h.env, "owner", NODE, null)).toBe(true);
    // The same step runs again right away, here on the same machine with a new job.
    expect(await openStep(h)).toMatchObject({ step: "implement", attempt: 2 });
    expect(h.dispatched).toHaveLength(2);
    expect(h.dispatched[1]!.id).not.toBe(first.id);
    expect(h.dispatched[1]!.prompt).toContain("ohne Ergebnis beendet");
    expect((await runOf(h, taskId))?.status).toBe("running");
    expect(await phases(h)).toEqual(["started", "lost", "started"]);

    await localImplementationFinished(h.env, "owner", NODE, green(first.id));
    expect(h.github.some((call) => call.method === "POST" && call.url.endsWith("/git/commits"))).toBe(false);
  });

  it("falls back to the cloud developer when the machine stays away, and asks the owner after a second loss", async () => {
    const h = setup();
    const taskId = await readyTicket(h);
    await h.db.prepare("UPDATE execution_nodes SET status = 'offline', active_session_id = NULL WHERE id = ?").bind(NODE).run();

    expect(await localImplementationLost(h.env, "owner", NODE, "Der Rechner ist nicht mehr verbunden.")).toBe(true);
    expect(await openStep(h)).toMatchObject({ step: "implement", attempt: 2 });
    expect(h.dispatched).toHaveLength(1);
    expect(h.chats.at(-1)).toMatchObject({ agentId: "developer" });
    expect(h.chats.at(-1)?.text).toContain("nicht mehr verbunden");
    expect(await shownProgress(h)).toBeNull();
    // Nothing is open for the machine any more.
    expect(await localImplementationLost(h.env, "owner", NODE, "noch einmal")).toBe(false);

    // The machine is back, takes the next round and loses it again: no third try without the owner.
    await h.db.prepare("UPDATE execution_nodes SET status = 'online', active_session_id = 's2', last_seen_at = unixepoch() WHERE id = ?").bind(NODE).run();
    const cloud = (await openStep(h))!;
    await stepFinished(h.env as Env, { tenantId: "owner", threadId: cloud.thread_id, outcome: "done", output: "Noch kein PR.\nÜbergabe:\n- offen" });
    expect(h.dispatched).toHaveLength(2);
    expect(await reconcileLocalImplementation(h.env, "owner", NODE, null)).toBe(true);
    expect(await runOf(h, taskId)).toMatchObject({ status: "waiting_owner", note: expect.stringContaining("zweite Mal") });
  });
});
