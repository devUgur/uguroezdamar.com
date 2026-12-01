import { afterEach, describe, expect, it, vi } from "vitest";
import { emit } from "../apps/api/src/events.ts";
import { localImplementationFinished, localImplementationProgress } from "../apps/api/src/nodes/implement.ts";
import { conversationRule } from "../apps/api/src/tools/team.ts";
import type { ImplementJob } from "../apps/api/src/nodes/port.ts";
import type { Seat } from "../apps/api/src/work/seats.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Office master plan, S2: a machine is a seat. Two paired machines and the cloud are three seats, each with its own
 * developer. Two tickets of two projects run at the same time on the two machines, a third goes to the cloud, and
 * GET /api/seats says who works on what. This is what the Office draws as workplaces.
 */
afterEach(() => vi.unstubAllGlobals());

const DESKTOP = "d6fd9abe-5902-40bc-a333-d2176ffbb709";
const LAPTOP = "a1b2c3d4-5902-40bc-a333-d2176ffbb709";
const BASE = "b".repeat(40);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function setup() {
  const chats: { agentId: string }[] = [];
  const dispatched: { node: string; job: ImplementJob }[] = [];
  const agents = { get: () => ({ chat: async (input: { agentId: string }) => { chats.push({ agentId: input.agentId }); return { accepted: true }; }, resume: async () => ({ accepted: true }), stop: async () => undefined }) };
  const sessions = {
    get: (name: string) => ({
      dispatch: async (job: ImplementJob) => { dispatched.push({ node: name.includes(DESKTOP) ? "desktop" : "laptop", job }); return true; },
      run: async () => null,
      fetch: async () => new Response(null),
      revoke: async () => undefined,
    }),
  };
  const h = apiHarness({ AGENTS: agents, NODE_SESSIONS: sessions, AGENT_GITHUB_TOKEN: "test-token" });
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (/\/git\/ref\/heads\/(main|dev)$/.test(url)) return json({ object: { sha: BASE } });
    if (url.includes("/git/ref/heads/agent/")) return json({ message: "Not Found" }, 404);
    if (url.includes("/compare/")) return json({ ahead_by: 0 });
    if (url.endsWith("/git/refs") && method === "POST") return json({});
    if (url.includes(`/git/commits/${BASE}`)) return json({ tree: { sha: "t1" } });
    if (url.endsWith("/git/trees")) return json({ sha: "t2" });
    if (url.endsWith("/git/commits") && method === "POST") return json({ sha: "c".repeat(40), html_url: "https://github.com/x" });
    if (url.includes("/git/refs/heads/agent/") && method === "PATCH") return json({});
    if (url.includes("/pulls?state=open")) return json([]);
    if (url.endsWith("/pulls") && method === "POST") return json({ number: 9, html_url: "https://github.com/pr/9" });
    return json({ message: "Not Found" }, 404);
  }));
  return { ...h, chats, dispatched };
}

type Harness = ReturnType<typeof setup>;

async function machines(h: Harness) {
  for (const id of ["alpha", "beta", "gamma"]) {
    await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES (?, 'owner', ?, ?, 'active', 'main', 'pr-only')").bind(id, id, `devUgur/${id}`).run();
    await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', ?, 'max')").bind(id).run();
  }
  await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'Desktop', 'h1', unixepoch() + 600, 'test'), ('e2', 'owner', 'Laptop', 'h2', unixepoch() + 600, 'test')").run();
  const caps = JSON.stringify({ host: { platform: "win32", logicalCpus: 20, memoryBytes: 34_000_000_000 }, containers: { available: true }, coders: ["claude"] });
  await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at, active_session_id, created_at) VALUES (?, 'owner', 'e1', 'Desktop', 'k1', 'online', ?, unixepoch(), 's1', unixepoch() - 20)").bind(DESKTOP, caps).run();
  await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at, active_session_id, created_at) VALUES (?, 'owner', 'e2', 'Laptop', 'k2', 'online', ?, unixepoch() - 5, 's2', unixepoch() - 10)").bind(LAPTOP, caps).run();
}

async function startTicket(h: Harness, projectId: string, title: string) {
  const created = (await h.request("/api/tasks", { method: "POST", body: { title, projectId, acceptanceCriteria: "- erledigt" } })).body as { id: string };
  await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
  expect((await h.request(`/api/tasks/${created.id}/delivery`, { method: "POST" })).status).toBe(202);
  return created.id;
}

const seats = async (h: Harness) => ((await h.request("/api/seats")).body as { seats: Seat[] }).seats;

describe("machines as seats", () => {
  it("shows every paired machine and the cloud as a seat with its own developer", async () => {
    const h = setup();
    await machines(h);
    const list = await seats(h);
    expect(list.map((seat) => [seat.id, seat.kind, seat.name, seat.status, seat.occupant.name])).toEqual([
      [`node:${DESKTOP}`, "node", "Desktop", "online", "Developer · Desktop"],
      [`node:${LAPTOP}`, "node", "Laptop", "online", "Developer · Laptop"],
      ["cloud", "cloud", "Cloud", "online", "Developer · Cloud"],
    ]);
    expect(list[0]).toMatchObject({ device: { platform: "win32", logicalCpus: 20 }, capabilities: { containers: true, coders: ["claude"] }, jobs: [], recent: [] });
    expect(new Set(list.map((seat) => seat.occupant.id)).size).toBe(3);

    // A revoked machine is no seat any more; an offline one stays, as an empty workplace.
    await h.db.prepare("UPDATE execution_nodes SET status = 'revoked' WHERE id = ?").bind(LAPTOP).run();
    await h.db.prepare("UPDATE execution_nodes SET status = 'offline' WHERE id = ?").bind(DESKTOP).run();
    expect((await seats(h)).map((seat) => [seat.name, seat.status])).toEqual([["Desktop", "offline"], ["Cloud", "online"]]);
  });

  it("runs two tickets of two projects on two machines at the same time and the third in the cloud", async () => {
    const h = setup();
    await machines(h);
    const first = await startTicket(h, "alpha", "Alpha: README");
    const second = await startTicket(h, "beta", "Beta: README");
    const third = await startTicket(h, "gamma", "Gamma: README");

    // One ticket per machine: the busy desktop is skipped for the second ticket, both machines for the third.
    expect(h.dispatched.map((entry) => entry.node)).toEqual(["desktop", "laptop"]);
    expect(h.chats).toEqual([{ agentId: "developer" }]);

    await localImplementationProgress(h.env, "owner", LAPTOP, { id: h.dispatched[1]!.job.id, phase: "coding" });
    const working = await seats(h);
    const jobOf = (name: string) => working.find((seat) => seat.name === name)!.jobs.map((job) => [job.taskId, job.projectId, job.phase]);
    expect(jobOf("Desktop")).toEqual([[first, "alpha", null]]);
    expect(jobOf("Laptop")).toEqual([[second, "beta", "coding"]]);
    expect(jobOf("Cloud")).toEqual([[third, "gamma", null]]);

    // The desktop finishes: its seat is free again and remembers what it did; the laptop still works.
    await localImplementationFinished(h.env, "owner", DESKTOP, {
      id: h.dispatched[0]!.job.id,
      ok: true,
      summary: "Fertig.\nÜbergabe:\n- fertig",
      files: [{ path: "README.md", content: "# Alpha\n" }],
      verify: { state: "passed", steps: [{ name: "check", command: "npm run check", exitCode: 0, durationMs: 900, output: "ok", truncated: false }] },
      durationMs: 60_000,
    });
    const after = await seats(h);
    const desktop = after.find((seat) => seat.name === "Desktop")!;
    expect(desktop.jobs).toEqual([]);
    expect(desktop.recent[0]).toMatchObject({ taskId: first, projectId: "alpha", status: "done" });
    expect(after.find((seat) => seat.name === "Laptop")!.jobs).toHaveLength(1);

    // The limits still hold: the first alpha ticket is in QA, so its project and the team are full.
    const waiting = (await h.request("/api/tasks", { method: "POST", body: { title: "Alpha: Lizenz", projectId: "alpha" } })).body as { id: string };
    await h.request(`/api/tasks/${waiting.id}`, { method: "PATCH", body: { status: "ready" } });
    expect((await h.request(`/api/tasks/${waiting.id}/delivery`, { method: "POST" })).status).toBe(429);

    // With room for it, the free desktop takes the next ticket.
    const owner = { "x-portal-scopes": "organization:write" };
    await h.request("/api/limits", { method: "PUT", headers: owner, body: { maxParallel: 5, version: 0 } });
    await h.request("/api/limits", { method: "PUT", headers: owner, body: { projectId: "alpha", maxParallel: 2, version: 0 } });
    expect((await h.request(`/api/tasks/${waiting.id}/delivery`, { method: "POST" })).status).toBe(202);
    expect(h.dispatched.map((entry) => entry.node)).toEqual(["desktop", "laptop", "desktop"]);
  });

  it("talks to the developer of each machine in a conversation of its own, and tells what he does", async () => {
    const h = setup();
    await machines(h);
    const seatId = `node:${DESKTOP}`;
    const talk = await h.request("/api/threads", { method: "POST", body: { agentId: "developer", projectId: null, seatId } });
    expect(talk.status).toBe(201);
    const id = (talk.body as { id: string; seatId: string }).id;
    expect((talk.body as { seatId: string }).seatId).toBe(seatId);
    expect((await h.request("/api/threads", { method: "POST", body: { agentId: "chef", seatId } })).status).toBe(400);
    expect((await h.request("/api/threads", { method: "POST", body: { agentId: "developer", seatId: "node:unknown" } })).status).toBe(400);
    expect((await seats(h)).map((seat) => seat.conversations)).toEqual([[id], [], []]);

    // A ticket on the desktop: its conversation takes no message while the machine works, the developer's own does.
    await startTicket(h, "alpha", "Alpha: README");
    const job = (await seats(h))[0]!.jobs[0]!;
    expect(job.status).toBe("running");
    expect((await h.request(`/api/threads/${job.threadId}/chat`, { method: "POST", body: { text: "Und?" } })).status).toBe(409);
    expect((await h.request(`/api/threads/${id}/chat`, { method: "POST", body: { text: "Was machst du?" } })).status).toBe(200);

    // Whatever happens in that conversation names its seat, so the office shows the answer at this developer and not
    // at the cloud's; every other conversation names none. And he answers as the developer of this machine.
    expect((await emit(h.env as never, { tenantId: "owner", agentId: "developer", threadId: id, type: "message", data: { text: "Hier." } })).seatId).toBe(seatId);
    expect((await emit(h.env as never, { tenantId: "owner", agentId: "developer", threadId: job.threadId, type: "thinking" })).seatId).toBeUndefined();
    expect(conversationRule({ name: "Desktop", online: true })).toContain("Developer · Desktop");
    expect(conversationRule(null)).not.toContain("Rechner");

    const context = { env: h.env, tenantId: "owner", agentId: "developer", threadId: id, projectId: "", repo: "", budget: {} as never };
    const status = (await toolByName("team_status")!.run({}, context)) as { working: { agent: string; place: string; doing: string; status: string }[] };
    expect(status.working[0]).toMatchObject({ place: "Desktop", doing: "Alpha: README", status: "arbeitet", you: true });
    await h.db.prepare("UPDATE workflow_steps SET status = 'waiting_approval' WHERE thread_id = ?").bind(job.threadId).run();
    const waiting = (await toolByName("team_status")!.run({}, context)) as typeof status;
    expect(waiting.working[0]?.status).toBe("wartet auf Ugurs Freigabe, arbeitet nicht");
    expect((await seats(h))[0]!.jobs[0]!.status).toBe("waiting_approval");

    // The history of a seat is its runs and conversations; the cloud's has neither.
    const threadsOf = async (seat: string) => [...new Set(((await h.request(`/api/events?agents=1&seat=${seat}`)).body as { threadId: string }[]).map((event) => event.threadId))];
    expect(await threadsOf(seatId)).toContain(job.threadId);
    expect(await threadsOf("cloud")).not.toContain(job.threadId);
  });
});
