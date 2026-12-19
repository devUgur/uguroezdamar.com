import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { SET_LIVE_VIEWERS } from "../apps/api/src/live/presence.ts";
import { askPrompt, localAskDelta, localAskFinished, localAskProgress, localAskTranscript, reconcileLocalAsk, ticketIn } from "../apps/api/src/nodes/ask.ts";
import { localImplementationFinished } from "../apps/api/src/nodes/implement.ts";
import { type AskJob, coderOutKey, type ImplementJob, NODE_JOB_KINDS, validAskJob, validImplementJob } from "../apps/api/src/nodes/port.ts";
import { cloudNotice, ThreadRuntime } from "../apps/api/src/runtime/thread-runtime.ts";
import { actorThread } from "../apps/api/src/runtime/thread-store.ts";
import { resumeWaitingSteps, stepFinished } from "../apps/api/src/workflow/engine.ts";
import { validAskJob as nodeAcceptsAsk, validImplementJob as nodeAcceptsImplement } from "../tooling/cli/src/commands/node-implement.ts";
import { NODE_JOBS } from "../tooling/cli/src/commands/node.ts";
import { apiHarness, aroundTheClock } from "./_helpers/api-env.ts";
import { memoryActorState } from "./_helpers/memory-actor.ts";

/**
 * Office master plan, section 0, next step 3 (ADR 0055): working in the Office as on one's own machine. A conversation
 * with the developer of a paired machine is answered on that machine by the coding CLI signed in there; the cloud only
 * answers when the machine cannot, and says why. What the owner asks to have built becomes a ticket of that machine, and
 * a project says where its tickets run. Simulated machine, simulated GitHub, the real runtime; the cloud's model is a stub.
 */
const model = vi.hoisted(() => ({ calls: [] as { system: string }[] }));
vi.mock("../apps/api/src/models/router.ts", async (original) => ({
  ...(await original<typeof import("../apps/api/src/models/router.ts")>()),
  ModelRouter: {
    load: async () => ({
      chat: async (_alias: string, request: { messages: { role: string; content: string | null }[] }) => {
        model.calls.push({ system: request.messages.find((message) => message.role === "system")?.content ?? "" });
        return { message: { role: "assistant", content: "Antwort des Cloud-Entwicklers." }, usage: { inputTokens: 100, outputTokens: 20 }, costUsd: 0.002, uncachedUsd: 0.002, target: { provider: "test", model: "cloud-model" }, priceSource: "catalog", keySource: null, attempts: [] };
      },
      offers: () => false,
      // No talk model in this scenario (flow-plan K2): every answer comes from the role's model.
      chain: () => [],
      keepsContentPrivate: () => false,
    }),
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  model.calls.length = 0;
});

const DESKTOP = "d6fd9abe-5902-40bc-a333-d2176ffbb709";
const LAPTOP = "a1b2c3d4-5902-40bc-a333-d2176ffbb709";
const SEAT = `node:${DESKTOP}`;
const BASE = "b".repeat(40);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/** The portal's owner: only he sets where a project runs. */
const OWNER = { "x-portal-scopes": "providers:write" };
const caps = (extra: Record<string, unknown> = {}) => JSON.stringify({ host: { name: "UGUR", platform: "win32" }, containers: { available: true }, coders: ["claude"], jobs: ["implement", "ask"], ...extra });

function setup() {
  const dispatched: { node: string; job: AskJob | ImplementJob }[] = [];
  const cloud: { agentId: string; taskId?: string }[] = [];
  const broadcasts: string[] = [];
  const github: { method: string; url: string }[] = [];
  const sessions = {
    get: (name: string) => ({
      dispatch: async (job: AskJob | ImplementJob) => { dispatched.push({ node: name.includes(DESKTOP) ? "desktop" : "laptop", job }); return true; },
      run: async () => null,
      fetch: async () => new Response(null),
      revoke: async () => undefined,
    }),
  };
  const h = apiHarness({ NODE_SESSIONS: sessions, AGENT_GITHUB_TOKEN: "test-token", HUB: { get: () => ({ broadcast: async (message: string) => void broadcasts.push(message) }) } });
  // Every conversation is the real runtime on in-memory actor state; a step of the cloud developer is only noted.
  const threads = new Map<string, ThreadRuntime>();
  (h.env as { AGENTS: unknown }).AGENTS = {
    get: (name: string) => {
      let runtime = threads.get(name);
      if (!runtime) {
        runtime = new ThreadRuntime(actorThread(memoryActorState().state), h.env);
        const chat = runtime.chat.bind(runtime);
        runtime.chat = async (input) => {
          if (input.taskId) cloud.push({ agentId: input.agentId, taskId: input.taskId });
          return chat(input);
        };
        threads.set(name, runtime);
      }
      return runtime;
    },
  };
  const created = new Set<string>();
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    github.push({ method, url });
    if (/\/git\/ref\/heads\/(main|dev)$/.test(url)) return json({ object: { sha: BASE } });
    if (url.includes("/git/ref/heads/agent/")) return [...created].some((branch) => url.endsWith(`/git/ref/heads/${branch}`)) ? json({ object: { sha: "c".repeat(40) } }) : json({ message: "Not Found" }, 404);
    if (url.includes("/compare/")) return json({ ahead_by: 0 });
    if (url.endsWith("/git/refs") && method === "POST") {
      created.add(String(JSON.parse(String(init?.body)).ref).replace("refs/heads/", ""));
      return json({});
    }
    if (url.includes(`/git/commits/${BASE}`)) return json({ tree: { sha: "t1" } });
    if (url.endsWith("/git/trees")) return json({ sha: "t2" });
    if (url.endsWith("/git/commits") && method === "POST") return json({ sha: "c".repeat(40), html_url: "https://github.com/x" });
    if (url.includes("/git/refs/heads/agent/") && method === "PATCH") return json({});
    if (url.includes("/pulls?state=open")) return json([]);
    if (url.endsWith("/pulls") && method === "POST") return json({ number: 9, html_url: "https://github.com/pr/9" });
    return json({ message: "Not Found" }, 404);
  }));
  const runtime = (threadId: string) => threads.get(`thread:${threadId}`)!;
  return { ...h, dispatched, cloud, broadcasts, github, runtime };
}

type Harness = ReturnType<typeof setup>;

async function office(h: Harness, options: { level?: string } = {}) {
  await aroundTheClock(h);
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode, visibility) VALUES ('mnp', 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only', 'private')").run();
  await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'mnp', ?)").bind(options.level ?? "max").run();
  // Several tickets of the project at once, so that a second one can meet a busy machine (the default is one).
  await h.db.prepare("INSERT INTO work_limits (tenant_id, scope, scope_id, max_parallel, version, updated_by) VALUES ('owner', 'project', 'mnp', 3, 1, 'test')").run();
  await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'Desktop', 'h1', unixepoch() + 600, 'test'), ('e2', 'owner', 'Laptop', 'h2', unixepoch() + 600, 'test')").run();
  await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at, active_session_id) VALUES (?, 'owner', 'e1', 'Desktop', 'k1', 'online', ?, unixepoch() - 30, 's1')").bind(DESKTOP, caps()).run();
}

/** A second machine, seen more recently: without a seat it would be picked first. */
const laptop = (h: Harness) =>
  h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at, active_session_id) VALUES (?, 'owner', 'e2', 'Laptop', 'k2', 'online', ?, unixepoch(), 's2')").bind(LAPTOP, caps()).run();

async function conversation(h: Harness, body: Record<string, unknown> = {}) {
  const created = await h.request("/api/threads", { method: "POST", body: { agentId: "developer", projectId: "mnp", seatId: SEAT, ...body } });
  expect(created.status).toBe(201);
  return (created.body as { id: string }).id;
}

/** The owner writes; the conversation's stage runs, as the host's wake-up would run it. */
async function say(h: Harness, threadId: string, text: string) {
  expect((await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text } })).status).toBe(200);
  await h.runtime(threadId).alarm();
}

const view = async (h: Harness, threadId: string) =>
  (await h.request(`/api/threads/${threadId}`)).body as { messages: { role: string; content: string | null }[]; status: { running: boolean }; events: { type: string; data: Record<string, unknown> | null; seatId?: string }[] };
const events = async (h: Harness, threadId: string, type: string) =>
  (await h.db.prepare("SELECT data, tokens_in FROM events WHERE thread_id = ? AND type = ? ORDER BY id").bind(threadId, type).all<{ data: string; tokens_in: number }>()).results.map((row) => ({ ...(JSON.parse(row.data) as Record<string, unknown>), tokensIn: row.tokens_in }));
const runsOf = async (h: Harness, threadId: string) =>
  (await h.db.prepare("SELECT seat_id, status, cost_usd, kind FROM runs WHERE thread_id = ? ORDER BY started_at").bind(threadId).all<{ seat_id: string | null; status: string; cost_usd: number; kind: string }>()).results;
const lastMessage = async (h: Harness, threadId: string) => (await view(h, threadId)).messages.at(-1)?.content ?? "";
const answer = (id: string, text: string, extra: Record<string, unknown> = {}) => ({ id, ok: true, text, discarded: 0, durationMs: 40_000, ...extra });

async function ticket(h: Harness, body: Record<string, unknown> = {}) {
  const created = (await h.request("/api/tasks", { method: "POST", body: { title: "README erweitern", projectId: "mnp", acceptanceCriteria: "- README beschreibt das Projekt", ...body } })).body as { id: string };
  await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
  return created.id;
}
const deliver = (h: Harness, taskId: string) => h.request(`/api/tasks/${taskId}/delivery`, { method: "POST" });
const runOf = (h: Harness, taskId: string) => h.db.prepare("SELECT status, step, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ status: string; step: string; note: string | null }>();
const openSteps = async (h: Harness) => (await h.db.prepare("SELECT step FROM workflow_steps WHERE status = 'running'").all<{ step: string }>()).results.length;
const implemented = (id: string) => ({ id, ok: true, summary: "Fertig.\nÜbergabe:\n- fertig", files: [{ path: "README.md", content: "# Projekt\n" }], verify: { state: "passed" as const, steps: [{ name: "check", command: "npm run check", exitCode: 0, durationMs: 900, output: "ok", truncated: false }] }, durationMs: 60_000 });

describe("the contract of a question", () => {
  it("is the same on the platform and on the machine, and a machine only gets what it says it takes", () => {
    expect([...NODE_JOBS]).toEqual([...NODE_JOB_KINDS]);
    const job: AskJob = { version: 1, kind: "ask", id: "11111111-1111-4111-8111-111111111111", repo: "devUgur/x", sha: BASE, coder: "claude", tier: "standard", prompt: "Frage", maxSeconds: 600, source: { path: "/api/nodes/jobs/11111111-1111-4111-8111-111111111111/source", token: "a".repeat(64) } };
    expect(validAskJob(job)).toBe(true);
    expect(nodeAcceptsAsk(job)).toBe(true);
    // A question is no implementation and the other way round: neither side runs one as the other.
    expect(validImplementJob(job)).toBe(false);
    expect(nodeAcceptsImplement(job)).toBe(false);
    expect(nodeAcceptsAsk({ ...job, kind: "implement" })).toBe(false);
    expect(nodeAcceptsAsk({ ...job, source: { ...job.source, path: "https://evil.example/source" } })).toBe(false);
    expect(nodeAcceptsAsk({ ...job, command: ["sh", "-c", "id"], prompt: "" })).toBe(false);
  });

  it("gives the CLI the rules, the conversation so far and the new message", () => {
    const prompt = askPrompt({ machine: "Desktop", project: "Mein neues Projekt", repo: "devUgur/x", branch: "main", history: [{ role: "user", text: "Wo liegt die Startseite?" }, { role: "assistant", text: "In app/page.tsx." }], messages: ["Und das Layout?"] });
    expect(prompt).toContain("Developer · Desktop");
    expect(prompt).toContain("Ändere keine Dateien");
    expect(prompt).toContain("Ugur: Wo liegt die Startseite?\n\nEntwickler: In app/page.tsx.");
    expect(prompt.endsWith("Ugurs neue Nachricht:\n\nUnd das Layout?")).toBe(true);
    // A long history is cut from the front; the new message always arrives whole.
    const long = askPrompt({ machine: "D", project: "P", repo: "a/b", branch: "main", history: Array.from({ length: 40 }, (_, index) => ({ role: "user" as const, text: `${index} ${"x".repeat(3_000)}` })), messages: ["Neu"] });
    expect(long.length).toBeLessThanOrEqual(60_000);
    expect(long).not.toContain("Ugur: 0 x");
    expect(long).toContain("Ugur: 39 x");
  });

  it("reads a ticket only from a well-formed block", () => {
    expect(ticketIn("Mache ich.\n\n```ticket\n{\"title\": \"Footer\", \"description\": \"d\", \"acceptanceCriteria\": \"- a\"}\n```")).toEqual({ text: "Mache ich.", ticket: { title: "Footer", description: "d", acceptanceCriteria: "- a" } });
    expect(ticketIn("Nur eine Antwort.")).toEqual({ text: "Nur eine Antwort.", ticket: null });
    expect(ticketIn("Kaputt.\n```ticket\n{nope\n```").ticket).toBeNull();
    expect(ticketIn("Ohne Titel.\n```ticket\n{\"description\": \"d\"}\n```").ticket).toBeNull();
  });
});

describe("a conversation with the developer of a machine", () => {
  it("is answered on that machine by its coding CLI, live, with its seat and without a price", async () => {
    const h = setup();
    await office(h);
    await h.db.prepare(SET_LIVE_VIEWERS).bind("main", 1, 1).run();
    const threadId = await conversation(h);
    await say(h, threadId, "Wo wird die Startseite gerendert?");

    // The machine got the question; no API model was asked.
    expect(h.dispatched).toHaveLength(1);
    const job = h.dispatched[0]!.job as AskJob;
    expect(h.dispatched[0]!.node).toBe("desktop");
    expect(validAskJob(job) && nodeAcceptsAsk(job)).toBe(true);
    expect(job).toMatchObject({ kind: "ask", repo: "devUgur/mein-neues-projekt", sha: BASE, coder: "claude" });
    expect(job.prompt).toContain("Wo wird die Startseite gerendert?");
    expect(model.calls).toHaveLength(0);
    expect((await view(h, threadId)).status.running).toBe(true);
    // The Office shows the machine at work on this conversation, not as free for the next ticket.
    const seatNow = async () => ((await h.request("/api/seats")).body as { seats: { id: string; readiness: { state: string }; answering: string | null }[] }).seats.find((seat) => seat.id === SEAT);
    expect(await seatNow()).toMatchObject({ readiness: { state: "working" }, answering: threadId });
    // A second message waits for the answer; the machine keeps its one job.
    expect(((await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Und die Tests?" } })).body as { busy?: boolean }).busy).toBe(true);
    expect(h.dispatched).toHaveLength(1);

    // Progress, transcript and live text travel the ways of an implementation.
    expect(await localAskProgress(h.env, "owner", DESKTOP, { id: job.id, phase: "source" })).toBe(true);
    expect(await localAskProgress(h.env, "owner", DESKTOP, { id: job.id, phase: "coding" })).toBe(true);
    expect(await localAskProgress(h.env, "owner", DESKTOP, { id: job.id, phase: "rm -rf /" })).toBe(false);
    expect(await localAskProgress(h.env, "owner", LAPTOP, { id: job.id, phase: "coding" })).toBe(false);
    expect(await localAskTranscript(h.env, "owner", DESKTOP, { id: job.id, items: [{ kind: "tool_call", step: 1, callId: "c1", tool: "Read", args: "app/page.tsx" }, { kind: "usage", step: 1, model: "sonnet", tokensIn: 1200, tokensOut: 80, cacheReadTokens: 0 }, { kind: "shell", step: 1, text: "rm -rf" }] })).toBe(true);
    expect(await localAskTranscript(h.env, "another", DESKTOP, { id: job.id, items: [{ kind: "text", step: 1, text: "fremd" }] })).toBe(false);
    expect(await localAskDelta(h.env, "owner", DESKTOP, { id: job.id, text: "Die Startseite" })).toBe(true);
    const steps = await events(h, threadId, "coder_step");
    expect(steps.map((step) => [step.kind, step.tokensIn])).toEqual([["tool_call", 0], ["usage", 1200]]);
    expect(h.broadcasts.map((message) => JSON.parse(message) as Record<string, unknown>).find((message) => message.type === "delta")).toMatchObject({ threadId, seatId: SEAT, text: "Die Startseite" });

    // An answer from another machine or tenant is not this conversation's.
    expect(await localAskFinished(h.env, "owner", LAPTOP, answer(job.id, "fremd"))).toBe(false);
    expect(await localAskFinished(h.env, "another", DESKTOP, answer(job.id, "fremd"))).toBe(false);

    // The machine's answer is the developer's message. What the CLI changed stays on the machine.
    expect(await localAskFinished(h.env, "owner", DESKTOP, answer(job.id, "Die Startseite rendert app/page.tsx.", { discarded: 2, files: [{ path: "README.md", content: "x" }] }))).toBe(true);
    const shown = await view(h, threadId);
    expect(shown.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(shown.messages[1]!.content).toBe("Die Startseite rendert app/page.tsx.\n\n2 geänderte Datei(en) verworfen: In einem Gespräch ändere ich nichts.");
    // Live, the message names its seat, so the Office shows it at the developer of this machine and not at the cloud's.
    expect(h.broadcasts.some((message) => message.includes('"type":"message"') && message.includes(`"seatId":"${SEAT}"`))).toBe(true);
    expect(h.github.some((call) => call.method !== "GET")).toBe(false);
    expect(model.calls).toHaveLength(0);
    expect(await seatNow()).toMatchObject({ readiness: { state: "ready" }, answering: null });

    // The run is the machine's: recorded with its seat, with tokens and without dollars.
    expect((await runsOf(h, threadId))[0]).toEqual({ seat_id: SEAT, status: "done", cost_usd: 0, kind: "chat" });
    // Its model turn stands in the usage ledger as the plan's: the program, the account's kind, no price (ADR 0057).
    expect((await h.db.prepare("SELECT provider, key_source, price_source, cost_usd FROM model_calls").all()).results).toEqual([{ provider: "claude-code", key_source: "subscription", price_source: "subscription", cost_usd: 0 }]);
    expect(await h.db.prepare("SELECT coder, account, account_mode FROM runs WHERE thread_id = ?").bind(threadId).first()).toEqual({ coder: "claude", account: "Abo", account_mode: "subscription" });
    expect((await events(h, threadId, "local_ask")).map((event) => event.step ? `${event.phase}:${event.step}` : event.phase)).toEqual(["started", "progress:source", "progress:coding", "answered"]);

    // The message that waited goes to the machine next: it is free again, and the CLI gets the conversation so far.
    await h.runtime(threadId).alarm();
    expect(h.dispatched).toHaveLength(2);
    expect((h.dispatched[1]!.job as AskJob).prompt).toContain("Entwickler: Die Startseite rendert app/page.tsx.");
    expect((h.dispatched[1]!.job as AskJob).prompt.endsWith("Ugurs neue Nachricht:\n\nUnd die Tests?")).toBe(true);
    // A late or repeated answer to the first question changes nothing.
    expect(await localAskFinished(h.env, "owner", DESKTOP, answer(job.id, "noch einmal"))).toBe(false);
    expect((await view(h, threadId)).messages).toHaveLength(3);
  });

  it("is answered by the cloud when the machine cannot, and the answer says why in one sentence", async () => {
    const h = setup();
    await office(h);
    const cases: [string, () => Promise<unknown>, string][] = [
      ["offline", () => h.db.prepare("UPDATE execution_nodes SET status = 'offline' WHERE id = ?").bind(DESKTOP).run(), "Der Rechner „Desktop“ ist offline."],
      ["without Docker", () => h.db.prepare("UPDATE execution_nodes SET status = 'online', capabilities_json = ? WHERE id = ?").bind(caps({ containers: { available: false } }), DESKTOP).run(), "Der Rechner „Desktop“ hat kein laufendes Docker."],
      ["an agent from before questions", () => h.db.prepare("UPDATE execution_nodes SET capabilities_json = ? WHERE id = ?").bind(JSON.stringify({ containers: { available: true }, coders: ["claude"] }), DESKTOP).run(), "Der Rechner „Desktop“ läuft mit einem älteren Agenten, der das noch nicht kann; starte ihn dort neu."],
      ["a project in the cloud only", async () => { await h.db.prepare("UPDATE execution_nodes SET capabilities_json = ? WHERE id = ?").bind(caps(), DESKTOP).run(); return h.request("/api/projects/mnp", { method: "PATCH", headers: OWNER, body: { placement: "cloud-only" } }); }, "Das Projekt „Mein neues Projekt“ ist auf „nur Cloud“ gestellt."],
    ];
    for (const [, arrange, reason] of cases) {
      await arrange();
      const threadId = await conversation(h);
      await say(h, threadId, "Was macht das Skript check?");
      expect(await lastMessage(h, threadId)).toBe(`${cloudNotice(reason)}\n\nAntwort des Cloud-Entwicklers.`);
      expect((await events(h, threadId, "message")).at(-1)?.text).toBe(`Aus der Cloud beantwortet: ${reason}\n\nAntwort des Cloud-Entwicklers.`);
      expect((await events(h, threadId, "local_ask")).at(-1)).toMatchObject({ phase: "cloud", reason });
      expect((await runsOf(h, threadId))[0]).toMatchObject({ seat_id: null, status: "done", cost_usd: 0.002 });
      // The cloud developer knows the reason and that a ticket from here belongs to this machine.
      expect(model.calls.at(-1)?.system).toContain(`weil: ${reason}`);
    }
    expect(h.dispatched).toHaveLength(0);
    expect(model.calls).toHaveLength(cases.length);

    // No project chosen: the machine would have no repository to read.
    await h.request("/api/projects/mnp", { method: "PATCH", headers: OWNER, body: { placement: null } });
    const general = await conversation(h, { projectId: null });
    await say(h, general, "Hallo");
    expect(await lastMessage(h, general)).toContain("Aus der Cloud beantwortet: In diesem Gespräch ist kein Projekt gewählt");
    // The cloud's own developer and the other agents are untouched: no seat, no notice.
    const cloudThread = await conversation(h, { seatId: null });
    await say(h, cloudThread, "Hallo");
    expect(await lastMessage(h, cloudThread)).toBe("Antwort des Cloud-Entwicklers.");
    expect(h.dispatched).toHaveLength(0);
  });

  it("keeps a machine to one job: while it implements, the cloud answers; while it answers, a ticket goes elsewhere", async () => {
    const h = setup();
    await office(h);
    // The machine implements a ticket.
    expect((await deliver(h, await ticket(h))).status).toBe(202);
    expect(h.dispatched.map((entry) => entry.job.kind)).toEqual(["implement"]);
    const threadId = await conversation(h);
    await say(h, threadId, "Was liegt in src/lib?");
    expect(h.dispatched).toHaveLength(1);
    expect(await lastMessage(h, threadId)).toContain("Aus der Cloud beantwortet: Der Rechner „Desktop“ arbeitet gerade an einem anderen Auftrag.");

    // The ticket is done, the machine is free: the next message is answered there.
    await localImplementationFinished(h.env, "owner", DESKTOP, implemented(h.dispatched[0]!.job.id));
    await say(h, threadId, "Und in src/ui?");
    expect(h.dispatched.map((entry) => entry.job.kind)).toEqual(["implement", "ask"]);

    // While it answers, a second ticket of a project that prefers machines is implemented in the cloud, and says why.
    const second = await ticket(h, { title: "Footer" });
    expect((await deliver(h, second)).status).toBe(202);
    expect(h.dispatched).toHaveLength(2);
    expect(h.cloud.at(-1)).toEqual({ agentId: "developer", taskId: second });
    const placed = (await h.db.prepare("SELECT data FROM events WHERE task_id = ? AND type = 'implementation_placed'").bind(second).first<{ data: string }>())!;
    expect(JSON.parse(placed.data)).toEqual({ where: "cloud", reason: "Der Rechner „Desktop“ arbeitet gerade an einem anderen Auftrag." });
  });

  it("hands the turn to the cloud when the CLI has no quota, the machine loses the question or never answers", async () => {
    const h = setup();
    await office(h);
    const threadId = await conversation(h);

    await say(h, threadId, "Erste Frage");
    await localAskFinished(h.env, "owner", DESKTOP, { id: h.dispatched[0]!.job.id, ok: false, text: "usage limit reached", discarded: 0, durationMs: 900, reason: "limit" });
    expect(await h.env.CONFIG.get(coderOutKey(DESKTOP, "claude"))).toBe("limit");
    await h.runtime(threadId).alarm();
    // Without a time from the CLI the pause is a guess, and the sentence says so (ADR 0059, Z1).
    expect(await lastMessage(h, threadId)).toMatch(/^Aus der Cloud beantwortet: Das Kontingent von Claude Code ist aufgebraucht\. Es pausiert bis etwa .+ und wird dann neu versucht\.\n\nAntwort des Cloud-Entwicklers\.$/);
    expect((await runsOf(h, threadId)).at(-1)).toMatchObject({ seat_id: null, status: "done" });
    // The paused CLI is not tried again with the next message.
    await say(h, threadId, "Zweite Frage");
    expect(h.dispatched).toHaveLength(1);
    expect(await lastMessage(h, threadId)).toContain("Der Rechner „Desktop“ hat kein Coding-CLI mit Kontingent.");

    // The machine restarts in the middle of a question: its heartbeat no longer names the job.
    await h.env.CONFIG.delete(coderOutKey(DESKTOP, "claude"));
    await say(h, threadId, "Dritte Frage");
    expect(h.dispatched).toHaveLength(2);
    expect(await reconcileLocalAsk(h.env, "owner", DESKTOP, h.dispatched[1]!.job.id)).toBe(false);
    expect(await reconcileLocalAsk(h.env, "owner", DESKTOP, null)).toBe(true);
    await h.runtime(threadId).alarm();
    expect(await lastMessage(h, threadId)).toContain("Aus der Cloud beantwortet: Der Rechner hat sich neu verbunden");

    // It never answers: the conversation's own limit ends the wait, and the machine's place is free again.
    await say(h, threadId, "Vierte Frage");
    expect(h.dispatched).toHaveLength(3);
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ["Date"] });
    try {
      await h.runtime(threadId).alarm();
      await h.runtime(threadId).alarm();
    } finally {
      vi.useRealTimers();
    }
    expect(await lastMessage(h, threadId)).toContain("Aus der Cloud beantwortet: Der Rechner hat in der vorgesehenen Zeit nicht geantwortet.");
    // Its late answer finds no open question.
    expect(await localAskFinished(h.env, "owner", DESKTOP, answer(h.dispatched[2]!.job.id, "zu spät"))).toBe(false);
  });

  it("stops waiting when the owner stops the conversation, and drops the machine's late answer", async () => {
    const h = setup();
    await office(h);
    const threadId = await conversation(h);
    await say(h, threadId, "Lange Frage");
    expect((await h.request(`/api/threads/${threadId}/stop`, { method: "POST" })).status).toBe(200);
    expect((await view(h, threadId)).status.running).toBe(false);
    // The machine is still at it, so it gets nothing new until it reports.
    await say(h, threadId, "Neue Frage");
    expect(h.dispatched).toHaveLength(1);
    expect(await lastMessage(h, threadId)).toContain("arbeitet gerade an einem anderen Auftrag");
    await localAskFinished(h.env, "owner", DESKTOP, answer(h.dispatched[0]!.job.id, "Antwort auf die gestoppte Frage"));
    expect((await view(h, threadId)).messages.some((message) => message.content?.includes("gestoppte Frage"))).toBe(false);
    await say(h, threadId, "Jetzt?");
    expect(h.dispatched).toHaveLength(2);
  });
});

describe("what the owner asks to have built in that conversation", () => {
  it("becomes a ticket of exactly that machine, which waits for it rather than run elsewhere", async () => {
    const h = setup();
    await office(h);
    await laptop(h);
    const threadId = await conversation(h);
    await say(h, threadId, "Bau einen Footer mit Impressum.");
    const said = "Das mache ich als Ticket.\n\n```ticket\n{\"title\": \"Footer mit Impressum\", \"description\": \"Footer in app/layout.tsx\", \"acceptanceCriteria\": \"- Footer zeigt den Link zum Impressum\"}\n```";
    await localAskFinished(h.env, "owner", DESKTOP, answer(h.dispatched[0]!.job.id, said));
    expect(await lastMessage(h, threadId)).toBe("Das mache ich als Ticket.\n\nTicket angelegt: „Footer mit Impressum“ (Backlog, für diesen Rechner). Starte es auf der Tafel, dann setze ich es hier um.");

    // Filed like any ticket of an agent: in the backlog, under the policy, started by nobody.
    const [task] = (await h.request("/api/tasks?project=mnp")).body as { id: string; title: string; status: string; seatId: string | null; createdBy: string }[];
    expect(task).toMatchObject({ title: "Footer mit Impressum", status: "backlog", seatId: SEAT, createdBy: "agent:developer" });
    expect((await h.db.prepare("SELECT decision FROM policy_decisions WHERE tool = 'task_create'").first<{ decision: string }>())?.decision).toBe("allow");
    expect(h.dispatched).toHaveLength(1);

    // The owner starts it: its machine implements it, although the laptop reported in more recently.
    await h.request(`/api/tasks/${task!.id}`, { method: "PATCH", body: { status: "ready" } });
    expect((await deliver(h, task!.id)).status).toBe(202);
    expect(h.dispatched.at(-1)).toMatchObject({ node: "desktop", job: { kind: "implement" } });
    expect(h.cloud).toEqual([]);

    // A second ticket of that machine while it works: it waits and says what for; neither the laptop nor the cloud takes it.
    const second = await ticket(h, { title: "Header", seatId: SEAT });
    const started = await deliver(h, second);
    expect(started.status).toBe(202);
    expect((started.body as { threadId: string | null }).threadId).toBeNull();
    expect(await runOf(h, second)).toMatchObject({ status: "running", step: "implement", note: "Dieses Ticket gehört einem Rechner und wartet auf ihn: Der Rechner „Desktop“ arbeitet gerade an einem anderen Auftrag." });
    expect(h.dispatched).toHaveLength(2);
    expect(h.cloud).toEqual([]);
    expect(await openSteps(h)).toBe(1);
    const shown = ((await h.request("/api/deliveries")).body as { taskId: string; status: string; note: string | null }[]).find((delivery) => delivery.taskId === second);
    expect(shown).toMatchObject({ status: "running", note: expect.stringContaining("wartet auf ihn") });

    // The machine finishes its ticket: the waiting one starts there at once, without a clock.
    await localImplementationFinished(h.env, "owner", DESKTOP, implemented(h.dispatched[1]!.job.id));
    expect(h.dispatched.filter((entry) => entry.job.kind === "implement").map((entry) => entry.node)).toEqual(["desktop", "desktop"]);
    expect((await runOf(h, second))?.note).toBeNull();
    expect((await h.db.prepare("SELECT COUNT(*) AS n FROM workflow_waits").first<{ n: number }>())?.n).toBe(0);
  });

  it("keeps a working machine busy when its note is not readable yet, and a refused job waits instead of failing", async () => {
    const h = setup();
    await office(h);
    const first = await ticket(h, { title: "Footer", seatId: SEAT });
    expect((await deliver(h, first)).status).toBe(202);
    expect(h.dispatched).toHaveLength(1);

    // The configuration store is only eventually consistent: the note of the first job is not there for the next reader.
    await h.env.CONFIG.delete(`node-impl-open:${DESKTOP}`);
    const second = await ticket(h, { title: "Header", seatId: SEAT });
    expect((await deliver(h, second)).status).toBe(202);
    expect(h.dispatched).toHaveLength(1);
    expect((await runOf(h, second))?.note).toContain("arbeitet gerade an einem anderen Auftrag");

    // A machine that refuses a job because it works: nothing failed, the ticket does not go to the owner.
    const jobId = h.dispatched[0]!.job.id;
    await h.env.CONFIG.put(`node-impl-open:${DESKTOP}`, jobId);
    await localImplementationFinished(h.env, "owner", DESKTOP, { id: jobId, ok: false, summary: "Der Node bearbeitet schon einen Auftrag.", files: [], verify: { state: "no_check", steps: [] }, durationMs: 0 } as never);
    expect((await runOf(h, first))?.status).toBe("running");
  });

  it("is filed by the cloud developer for that machine as well, and a ticket can be freed for any seat", async () => {
    const h = setup();
    await office(h);
    await h.db.prepare("UPDATE execution_nodes SET status = 'offline' WHERE id = ?").bind(DESKTOP).run();
    const threadId = await conversation(h);
    const { toolByName } = await import("../apps/api/src/tools/registry.ts");
    const context = { env: h.env as Env, tenantId: "owner", agentId: "developer", threadId, projectId: "mnp", repo: "devUgur/mein-neues-projekt", budget: { take: () => undefined, remaining: 40 } as never };
    const created = (await toolByName("task_create")!.run({ title: "Dunkles Design", acceptanceCriteria: "- umschaltbar", seatId: `node:${LAPTOP}` }, context)) as { id: string; seatId?: string };
    // The seat comes from the conversation, not from what a model wrote.
    expect(created.seatId).toBe(SEAT);

    // Its machine is offline: started, the ticket waits for it.
    await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
    await deliver(h, created.id);
    expect((await runOf(h, created.id))?.note).toContain("Der Rechner „Desktop“ ist offline.");
    expect(h.cloud).toEqual([]);
    // The owner frees it: with machines first and none ready, the cloud implements it.
    expect((await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { seatId: "node:00000000-0000-4000-8000-000000000000" } })).status).toBe(400);
    expect((await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { seatId: null } })).status).toBe(200);
    expect(h.cloud).toEqual([{ agentId: "developer", taskId: created.id }]);
    expect((await runOf(h, created.id))?.note).toBeNull();
  });
});

describe("where a project is implemented", () => {
  it("is machines first by default, and the owner sets it per project together with the coding CLI", async () => {
    const h = setup();
    await office(h);
    const project = async () => ((await h.request("/api/projects")).body as { id: string; placement: string; coder: string | null }[]).find((entry) => entry.id === "mnp");
    expect(await project()).toMatchObject({ placement: "local-first", coder: null });
    expect((await h.request("/api/projects/mnp", { method: "PATCH", headers: OWNER, body: { placement: "wherever" } })).status).toBe(400);
    expect((await h.request("/api/projects/mnp", { method: "PATCH", headers: OWNER, body: { placement: "local-only" } })).status).toBe(200);
    expect((await h.request("/api/projects/mnp", { method: "PATCH", headers: OWNER, body: { coder: "codex" } })).status).toBe(200);
    expect(await project()).toMatchObject({ placement: "local-only", coder: "codex" });
    expect((await h.request("/api/projects/mnp", { method: "PATCH", headers: OWNER, body: { placement: null } })).status).toBe(200);
    expect(await project()).toMatchObject({ placement: "local-first" });
  });

  it("local-only: a ticket waits for a free machine, says so, and starts when one reports in", async () => {
    const h = setup();
    await office(h);
    await h.request("/api/projects/mnp", { method: "PATCH", headers: OWNER, body: { placement: "local-only" } });
    await h.db.prepare("UPDATE execution_nodes SET status = 'offline' WHERE id = ?").bind(DESKTOP).run();

    const taskId = await ticket(h);
    expect((await deliver(h, taskId)).status).toBe(202);
    expect(await runOf(h, taskId)).toMatchObject({ status: "running", step: "implement", note: "Das Projekt arbeitet nur auf deinen Rechnern, das Ticket wartet auf einen: Kein Rechner ist verbunden." });
    expect((await h.db.prepare("SELECT status FROM tasks WHERE id = ?").bind(taskId).first())?.status).toBe("in_progress");
    expect(h.cloud).toEqual([]);
    expect(h.dispatched).toHaveLength(0);
    expect(await openSteps(h)).toBe(0);

    // Still nobody there: it keeps waiting, and the same reason is not announced again.
    const announced = async () => (await h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE task_id = ? AND type = 'workflow_updated'").bind(taskId).first<{ n: number }>())?.n;
    const before = await announced();
    expect(await resumeWaitingSteps(h.env as Env, "owner")).toBe(0);
    expect(await announced()).toBe(before);

    // The machine comes back without a signed-in CLI: the reason changes, the ticket still waits.
    await h.db.prepare("UPDATE execution_nodes SET status = 'online', last_seen_at = unixepoch(), capabilities_json = ? WHERE id = ?").bind(caps({ coders: [] }), DESKTOP).run();
    expect(await resumeWaitingSteps(h.env as Env, "owner")).toBe(0);
    expect((await runOf(h, taskId))?.note).toContain("Der Rechner „Desktop“ hat kein angemeldetes Coding-CLI.");

    // Ready: the ticket starts on it. Nothing of it ever ran in the cloud.
    await h.db.prepare("UPDATE execution_nodes SET capabilities_json = ? WHERE id = ?").bind(caps(), DESKTOP).run();
    expect(await resumeWaitingSteps(h.env as Env)).toBe(1);
    expect(h.dispatched.map((entry) => [entry.node, entry.job.kind])).toEqual([["desktop", "implement"]]);
    expect(await runOf(h, taskId)).toMatchObject({ status: "running", note: null });
    expect(h.cloud).toEqual([]);
    expect(model.calls).toHaveLength(0);

    // A cancelled ticket no longer waits.
    const other = await ticket(h, { title: "Zweites" });
    await deliver(h, other);
    expect((await runOf(h, other))?.note).toContain("arbeitet gerade an einem anderen Auftrag");
    expect((await h.request(`/api/tasks/${other}/delivery/cancel`, { method: "POST" })).status).toBe(200);
    await localImplementationFinished(h.env, "owner", DESKTOP, implemented(h.dispatched[0]!.job.id));
    expect(h.dispatched).toHaveLength(1);
  });

  it("local-only below the level machines work from: the ticket waits and names the level", async () => {
    const h = setup();
    await office(h, { level: "manual" });
    await h.request("/api/projects/mnp", { method: "PATCH", headers: OWNER, body: { placement: "local-only" } });
    const taskId = await ticket(h);
    await deliver(h, taskId);
    expect((await runOf(h, taskId))?.note).toContain("Die Umsetzung auf Rechnern beginnt ab Autonomie „Ausgewogen“");
    expect(h.cloud).toEqual([]);
    // A question changes nothing and needs no level: the machine still answers the conversation.
    const threadId = await conversation(h);
    await say(h, threadId, "Was fehlt für Ausgewogen?");
    expect(h.dispatched.map((entry) => entry.job.kind)).toEqual(["ask"]);
    // The owner lets the project fall back to the cloud: the waiting ticket starts there.
    await h.request("/api/projects/mnp", { method: "PATCH", headers: OWNER, body: { placement: null } });
    expect(h.cloud).toEqual([{ agentId: "developer", taskId }]);
  });

  it("cloud-only: a free machine gets neither the ticket nor the ticket's seat", async () => {
    const h = setup();
    await office(h);
    await h.request("/api/projects/mnp", { method: "PATCH", headers: OWNER, body: { placement: "cloud-only" } });
    const taskId = await ticket(h);
    await deliver(h, taskId);
    expect(h.dispatched).toHaveLength(0);
    expect(h.cloud).toEqual([{ agentId: "developer", taskId }]);
    // The project asked for the cloud: that is no fallback and needs no explanation.
    expect(await h.db.prepare("SELECT 1 FROM events WHERE type = 'implementation_placed'").first()).toBeNull();
    const { toolByName } = await import("../apps/api/src/tools/registry.ts");
    const threadId = await conversation(h);
    const created = (await toolByName("task_create")!.run({ title: "Nur Cloud", acceptanceCriteria: "- a" }, { env: h.env as Env, tenantId: "owner", agentId: "developer", threadId, projectId: "mnp", repo: "devUgur/mein-neues-projekt", budget: { take: () => undefined, remaining: 40 } as never })) as { seatId?: string };
    expect(created.seatId).toBeUndefined();
  });
});

describe("the planning step of an initiative (ADR 0058, B3)", () => {
  const PLAN = JSON.stringify({
    epics: [{ key: "web", title: "Startseite", goal: "Besucher sehen das Projekt.", tickets: [{ key: "home", title: "Startseite bauen", kind: "story", description: "Startseite mit Titel und Text, mit Test.", acceptanceCriteria: ["Startseite zeigt den Titel"], claims: [{ when: "die Tests laufen", then: "sind sie grün", evidence: "test", with: "pnpm test" }], serves: "Meilenstein 1: Anmeldung klappt", points: 2, areas: ["app/"] }] }],
    sprints: [{ name: "Sprint 1", goal: "Die Startseite steht.", tickets: ["home"] }],
  });

  async function planning(h: Harness) {
    await office(h);
    const created = await h.request("/api/initiatives", { method: "POST", body: { projectId: "mnp", title: "Startseite", brief: "Eine Startseite, die das Projekt in zwei Sätzen erklärt." } });
    const initiativeId = (created.body as { initiativeId: string }).initiativeId;
    const step = () => h.db.prepare("SELECT thread_id, step, status FROM workflow_steps WHERE status = 'running' ORDER BY started_at DESC, rowid DESC").first<{ thread_id: string; step: string }>();
    await stepFinished(h.env, { tenantId: "owner", threadId: (await step())!.thread_id, outcome: "done", output: "Ziel klar.\nÜbergabe:\n- klar" });
    const plan = (await step())!;
    expect(plan.step).toBe("plan");
    await h.runtime(plan.thread_id).alarm();
    return { initiativeId, threadId: plan.thread_id };
  }

  it("is thought through on a machine with the strongest model of the plan, and the platform files the plan", async () => {
    const h = setup();
    const { initiativeId, threadId } = await planning(h);
    expect(h.dispatched).toHaveLength(1);
    const job = h.dispatched[0]!.job as AskJob;
    expect(nodeAcceptsAsk(job)).toBe(true);
    expect(job).toMatchObject({ kind: "ask", tier: "large", maxSeconds: 1_200 });
    expect(job.prompt).toContain("```plan");
    expect(job.prompt).toContain("Eine Startseite, die das Projekt in zwei Sätzen erklärt.");
    expect(model.calls).toHaveLength(0);

    expect(await localAskFinished(h.env, "owner", DESKTOP, answer(job.id, `Ziel: Startseite.\nÜbergabe:\n- ein Ticket\n\n\`\`\`plan\n${PLAN}\n\`\`\``))).toBe(true);
    expect(model.calls).toHaveLength(0);
    expect(await lastMessage(h, threadId)).toMatch(/Auf dem Rechner geplant und angelegt: 1 Epics, 1 Tickets; Sprints: Sprint 1 \(1\)/);
    const stepRow = await h.db.prepare("SELECT status FROM workflow_steps WHERE thread_id = ?").bind(threadId).first<{ status: string }>();
    expect(stepRow?.status).toBe("done");
    const [initiative] = (await h.request("/api/initiatives?project=mnp")).body as { id: string; planning: { status: string }; backlog: Record<string, number> }[];
    expect(initiative).toMatchObject({ id: initiativeId, planning: { status: "awaiting_acceptance" }, backlog: { epic: 1, story: 1 } });
    expect((await runsOf(h, threadId))[0]).toMatchObject({ seat_id: SEAT, status: "done", cost_usd: 0 });
  });

  it("lets the Designer draw on a machine too, and holds the flow at the design for Ugur (O4)", async () => {
    const h = setup();
    await office(h);
    const created = await h.request("/api/initiatives", { method: "POST", body: { projectId: "mnp", title: "Startseite", brief: "Eine Startseite, die das Projekt in zwei Sätzen erklärt.", design: true } });
    const initiativeId = (created.body as { initiativeId: string }).initiativeId;
    const step = () => h.db.prepare("SELECT thread_id, step, agent_id FROM workflow_steps WHERE status = 'running' ORDER BY started_at DESC, rowid DESC").first<{ thread_id: string; step: string; agent_id: string }>();
    await stepFinished(h.env, { tenantId: "owner", threadId: (await step())!.thread_id, outcome: "done", output: "Ziel klar.\nÜbergabe:\n- klar" });
    const design = (await step())!;
    expect(design).toMatchObject({ step: "design", agent_id: "designer" });
    await h.runtime(design.thread_id).alarm();

    expect(h.dispatched).toHaveLength(1);
    const job = h.dispatched[0]!.job as AskJob;
    expect(job).toMatchObject({ kind: "ask", tier: "large" });
    expect(job.prompt).toContain("Du entwirfst auf dem Rechner");
    expect(job.prompt).toContain("kein ask_owner");
    expect(model.calls).toHaveLength(0);

    const screen = "<!doctype html>\n<html lang=\"de\"><body><h1>Start</h1></body></html>";
    const drawn = `# Entwurf: Startseite\nBesucher verstehen das Projekt in zwei Sätzen, ohne zu scrollen. Ein Bildschirm genügt.\n\n\`\`\`html start\n${screen}\n\`\`\`\n\nÜbergabe:\n- ein Bildschirm`;
    expect(await localAskFinished(h.env, "owner", DESKTOP, answer(job.id, drawn))).toBe(true);
    expect(model.calls).toHaveLength(0);
    expect(await h.db.prepare("SELECT status, step FROM workflow_runs WHERE task_id = ?").bind(initiativeId).first()).toEqual({ status: "awaiting_acceptance", step: "design" });
    const [initiative] = (await h.request("/api/initiatives?project=mnp")).body as { design: { screens: { name: string }[] } }[];
    expect(initiative!.design.screens.map((entry) => entry.name)).toEqual(["start"]);
  });

  it("goes to the cloud planner when the machine's plan cannot be filed", async () => {
    const h = setup();
    const { threadId } = await planning(h);
    const job = h.dispatched[0]!.job as AskJob;
    expect(await localAskFinished(h.env, "owner", DESKTOP, answer(job.id, "Welche Datenbank soll es sein? Vorschlag: keine."))).toBe(true);
    expect((await events(h, threadId, "local_ask")).at(-1)).toMatchObject({ phase: "cloud", reason: expect.stringMatching(/keinen verwendbaren Plan/) });
    await h.runtime(threadId).alarm();
    expect(model.calls).toHaveLength(1);
    expect(await h.db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE kind = 'story'").first<{ n: number }>()).toEqual({ n: 0 });
  });
});
