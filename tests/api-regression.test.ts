import { afterEach, describe, expect, it, vi } from "vitest";
// The API first, as the application loads it: the modules below are part of its import graph.
import { apiHarness, aroundTheClock } from "./_helpers/api-env.ts";
import { caseResults, roundBranch, type RoundView } from "../apps/api/src/evaluation/regression.ts";
import { loadScorecard } from "../apps/api/src/evaluation/scorecard.ts";
import type { ImplementJob } from "../apps/api/src/nodes/port.ts";
import { taskBaseSha } from "../apps/api/src/work/base.ts";

/**
 * Audit of 02.12.2026, step 1: the regression collection. A case is a task from real work with the commit it starts
 * from; a round runs every case as an ordinary ticket that is never merged; the result is read from what happened.
 */
const owner = { "x-portal-scopes": "organization:write" };
const HEAD = "a".repeat(40);
const OLD = "b".repeat(40);
const NODE = "11111111-2222-4333-8444-555555555555";
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

function setup() {
  const dispatched: ImplementJob[] = [];
  const github: { method: string; url: string }[] = [];
  const agents = { get: () => ({ chat: async () => ({ accepted: true }), resume: async () => ({ accepted: true }), stop: async () => undefined }) };
  const sessions = { get: () => ({ dispatch: async (job: ImplementJob) => { dispatched.push(job); return true; }, run: async () => null, fetch: async () => new Response(null), revoke: async () => undefined }) };
  const h = apiHarness({ AGENTS: agents, NODE_SESSIONS: sessions, AGENT_GITHUB_TOKEN: "test-token" });
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    github.push({ method, url });
    if (url.includes("/git/ref/heads/main")) return json({ object: { sha: HEAD } });
    if (url.includes("/git/ref/heads/agent/")) return json({ message: "Not Found" }, 404);
    if (url.includes("/pulls?state=open")) return json(url.includes("regression-") ? [{ number: 7 }] : []);
    if (url.includes("/pulls/7") && method === "PATCH") return json({ state: "closed" });
    if (url.includes("/git/refs/heads/agent/") && method === "DELETE") return new Response(null, { status: 204 });
    return json({ message: "Not Found" }, 404);
  }));
  return { ...h, dispatched, github };
}

async function project(h: ReturnType<typeof setup>, level = "max") {
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES ('mnp', 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only')").run();
  await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'mnp', ?)").bind(level).run();
}

async function machine(h: ReturnType<typeof setup>) {
  await aroundTheClock(h);
  await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'Rechner', 'h', unixepoch() + 600, 'test')").run();
  await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at, active_session_id) VALUES (?, 'owner', 'e1', 'Rechner', 'k', 'online', ?, unixepoch(), 's1')")
    .bind(NODE, JSON.stringify({ containers: { available: true }, coders: ["claude"] })).run();
}

const newCase = (h: ReturnType<typeof setup>, body: Record<string, unknown>) => h.request("/api/regression/cases", { method: "POST", headers: owner, body });
const view = async (h: ReturnType<typeof setup>) => (await h.request("/api/regression?project=mnp")).body as { cases: { id: string; baseSha: string; active: boolean }[]; rounds: RoundView[] };

afterEach(() => vi.unstubAllGlobals());

describe("a case of the regression collection", () => {
  it("is taken from a real ticket, with its text and the commit the work starts from", async () => {
    const h = setup();
    await project(h);
    const { id: taskId } = (await h.request("/api/tasks", { method: "POST", body: { title: "README erweitern", description: "Projektbeschreibung", projectId: "mnp", acceptanceCriteria: "- README beschreibt das Projekt" } })).body as { id: string };
    const created = await newCase(h, { taskId, note: "QA gab zweimal zurück" });
    expect(created.status).toBe(201);
    // No commit was recorded for the ticket, so the case starts where the target branch stands now.
    expect(created.body).toMatchObject({ projectId: "mnp", title: "README erweitern", acceptance: "- README beschreibt das Projekt", baseSha: HEAD, sourceTaskId: taskId, active: true });
    // A commit the owner names wins.
    expect((await newCase(h, { projectId: "mnp", title: "Lizenz ergänzen", acceptance: "- LICENSE vorhanden", baseSha: OLD })).body).toMatchObject({ baseSha: OLD, sourceTaskId: null });
  });

  it("is refused when it could measure nothing", async () => {
    const h = setup();
    await project(h);
    // Without criteria the QA may only hand the ticket to the owner.
    expect((await newCase(h, { projectId: "mnp", title: "Ohne Kriterien" })).status).toBe(400);
    expect((await newCase(h, { projectId: "mnp", title: "x", acceptance: "- y", baseSha: "abc" })).status).toBe(400);
    expect((await newCase(h, { projectId: "gibt-es-nicht", title: "x", acceptance: "- y" })).status).toBe(404);
    expect((await newCase(h, { taskId: "99999999-9999-4999-8999-999999999999" })).status).toBe(404);
    expect((await h.request("/api/regression/cases", { method: "POST", body: { projectId: "mnp", title: "x", acceptance: "- y" } })).status).toBe(403);
  });
});

describe("a round", () => {
  it("runs every active case as a ticket from its own commit, within the limits of the owner", async () => {
    const h = setup();
    await project(h);
    await machine(h);
    await newCase(h, { projectId: "mnp", title: "Lizenz ergänzen", acceptance: "- LICENSE vorhanden", baseSha: OLD });
    await newCase(h, { projectId: "mnp", title: "README erweitern", acceptance: "- README beschreibt das Projekt" });
    const off = (await newCase(h, { projectId: "mnp", title: "Ruht", acceptance: "- x" })).body as { id: string };
    expect((await h.request(`/api/regression/cases/${off.id}`, { method: "PUT", headers: owner, body: { active: false } })).status).toBe(200);

    expect((await h.request("/api/regression/rounds", { method: "POST", body: { projectId: "mnp" } })).status).toBe(403);
    const started = await h.request("/api/regression/rounds", { method: "POST", headers: owner, body: { projectId: "mnp", label: "Sonnet 5.5" } });
    expect(started.status).toBe(201);
    // Two active cases, two tickets; one per project runs at a time, the other waits for room.
    expect(started.body).toMatchObject({ tickets: 2, started: 1 });
    const { roundId } = started.body as { roundId: string };
    const { results: tickets } = await h.db.prepare("SELECT title, status, base_sha, description FROM tasks t JOIN eval_round_cases rc ON rc.task_id = t.id WHERE t.eval_round_id = ? ORDER BY rc.position").bind(roundId).all<{ title: string; status: string; base_sha: string; description: string }>();
    expect(tickets.map((ticket) => [ticket.title, ticket.status, ticket.base_sha])).toEqual([["[Regression Sonnet 5.5] Lizenz ergänzen", "in_progress", OLD], ["[Regression Sonnet 5.5] README erweitern", "ready", HEAD]]);
    expect(tickets[0]!.description).toContain("agent/regression-");
    // The machine gets the checkout of the commit the case names, not of the head of main.
    expect(h.dispatched).toHaveLength(1);
    expect(h.dispatched[0]!.sha).toBe(OLD);

    // One round per project at a time.
    expect((await h.request("/api/regression/rounds", { method: "POST", headers: owner, body: { projectId: "mnp" } })).status).toBe(409);
    const { rounds } = await view(h);
    expect(rounds).toHaveLength(1);
    expect(rounds[0]).toMatchObject({ label: "Sonnet 5.5", status: "running", firstPass: null, finalPass: null });
    expect(rounds[0]!.results.map((result) => result.outcome)).toEqual(["open", "open"]);
  });

  it("starts the branch of its tickets at the fixed commit, and of an ordinary ticket nowhere special", async () => {
    const h = setup();
    await project(h, "manual");
    await newCase(h, { projectId: "mnp", title: "Lizenz ergänzen", acceptance: "- LICENSE vorhanden", baseSha: OLD });
    const { roundId } = (await h.request("/api/regression/rounds", { method: "POST", headers: owner, body: { projectId: "mnp" } })).body as { roundId: string };
    const ticket = (await h.db.prepare("SELECT id FROM tasks WHERE eval_round_id = ?").bind(roundId).first<{ id: string }>())!;
    expect(await taskBaseSha(h.env, "owner", ticket.id)).toBe(OLD);
    const { id: ordinary } = (await h.request("/api/tasks", { method: "POST", body: { title: "Gewöhnlich", projectId: "mnp" } })).body as { id: string };
    expect(await taskBaseSha(h.env, "owner", ordinary)).toBeNull();
    expect(await taskBaseSha(h.env, "owner", undefined)).toBeNull();
  });

  it("is never merged, whatever the autonomy, and stays out of the figures of real work", async () => {
    const h = setup();
    await project(h);
    await newCase(h, { projectId: "mnp", title: "Lizenz ergänzen", acceptance: "- LICENSE vorhanden", baseSha: OLD });
    const { roundId } = (await h.request("/api/regression/rounds", { method: "POST", headers: owner, body: { projectId: "mnp" } })).body as { roundId: string };
    const ticket = (await h.db.prepare("SELECT id FROM tasks WHERE eval_round_id = ?").bind(roundId).first<{ id: string }>())!;
    // The QA passed and the ticket waits for acceptance: the owner asks to complete it.
    await h.db.prepare("UPDATE workflow_runs SET status = 'awaiting_acceptance' WHERE task_id = ?").bind(ticket.id).run();
    const before = h.github.length;
    const completed = await h.request(`/api/tasks/${ticket.id}/delivery/complete`, { method: "POST", headers: { "x-portal-scopes": "github:write" } });
    expect(completed.body).toMatchObject({ merged: false });
    expect((completed.body as { note: string }).note).toContain("nie gemergt");
    // Nothing was asked of GitHub: no merge was even tried.
    expect(h.github.slice(before)).toEqual([]);
    expect((await loadScorecard(h.env, "owner", 30)).implementations).toEqual([]);
  });

  it("is closed by closing its pull requests, removing its branches and taking its tickets off the board", async () => {
    const h = setup();
    await project(h);
    const created = (await newCase(h, { projectId: "mnp", title: "Lizenz ergänzen", acceptance: "- LICENSE vorhanden", baseSha: OLD })).body as { id: string };
    const { roundId } = (await h.request("/api/regression/rounds", { method: "POST", headers: owner, body: { projectId: "mnp" } })).body as { roundId: string };
    expect((await h.request(`/api/regression/rounds/${roundId}/close`, { method: "POST" })).status).toBe(403);
    const closed = await h.request(`/api/regression/rounds/${roundId}/close`, { method: "POST", headers: owner });
    expect(closed.body).toEqual({ closed: true, left: [] });
    const branch = roundBranch(roundId, created.id);
    expect(h.github.some((call) => call.method === "PATCH" && call.url.endsWith("/pulls/7"))).toBe(true);
    expect(h.github.some((call) => call.method === "DELETE" && call.url.endsWith(`/git/refs/heads/${branch}`))).toBe(true);
    expect(await h.db.prepare("SELECT status FROM tasks WHERE eval_round_id = ?").bind(roundId).first()).toMatchObject({ status: "done" });
    expect(await h.db.prepare("SELECT status FROM workflow_runs").first()).toMatchObject({ status: "cancelled" });
    expect((await view(h)).rounds[0]).toMatchObject({ status: "closed" });
    // Closing twice changes nothing, and the next round may start.
    expect((await h.request(`/api/regression/rounds/${roundId}/close`, { method: "POST", headers: owner })).body).toEqual({ closed: true, left: [] });
    expect((await h.request("/api/regression/rounds", { method: "POST", headers: owner, body: { projectId: "mnp" } })).status).toBe(201);
    expect((await h.request(`/api/regression/cases/${created.id}`, { method: "DELETE", headers: owner })).status).toBe(200);
    expect((await h.request(`/api/regression/cases/${created.id}`, { method: "DELETE", headers: owner })).status).toBe(404);
  });
});

describe("the result of a case", () => {
  const row = (over: Record<string, unknown>) => ({
    case_id: "c1", title: "Fall", task_id: "t1", step_id: "s1", run_id: "r", step: "implement", thread_id: "th1", attempt: 1, status: "done", started_at: 1_000, finished_at: 1_600, verdict: null,
    provider: "anthropic", model: "claude-sonnet-5-5", seat_id: null, cost_usd: 0.1, ...over,
  });

  it("is what became of the first implementation, and whether the QA passed it in the end", () => {
    const results = caseResults([
      // Case 1: sent back once, then passed on a machine.
      row({}),
      row({ step_id: "s2", step: "qa", thread_id: "th2", started_at: 1_700, finished_at: 1_800, verdict: "changes_requested", cost_usd: 0.02 }),
      row({ step_id: "s3", thread_id: "th3", attempt: 2, started_at: 1_900, finished_at: 2_500, seat_id: "node:x", cost_usd: 0 }),
      row({ step_id: "s4", step: "qa", thread_id: "th4", started_at: 2_600, finished_at: 2_800, verdict: "pass", cost_usd: 0.02 }),
      // Case 2: passed at once. Case 3: its ticket never started.
      row({ case_id: "c2", task_id: "t2", step_id: "s5", run_id: "r2" }),
      row({ case_id: "c2", task_id: "t2", step_id: "s6", run_id: "r2", step: "qa", started_at: 1_700, finished_at: 1_750, verdict: "pass", cost_usd: 0 }),
      row({ case_id: "c3", task_id: "t3", step_id: null, run_id: null, step: null, thread_id: null, started_at: null, finished_at: null, cost_usd: null }),
    ] as never);
    expect(results.map((result) => [result.caseId, result.outcome, result.passed, result.attempts])).toEqual([["c1", "rework", true, 2], ["c2", "accepted", true, 1], ["c3", "open", false, 0]]);
    expect(results[0]).toMatchObject({ model: "anthropic/claude-sonnet-5-5", place: "cloud", costUsd: 0.14, minutes: 30, threadId: "th1" });
    expect(results[2]).toMatchObject({ model: null, place: null, minutes: null });
  });
});
