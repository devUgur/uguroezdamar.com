import { afterEach, describe, expect, it, vi } from "vitest";
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { ThreadRuntime } from "../apps/api/src/runtime/thread-runtime.ts";
import { actorThread } from "../apps/api/src/runtime/thread-store.ts";
import { delegate, MAX_DEPTH, refusal } from "../apps/api/src/work/delegation.ts";
import { excerpt } from "../apps/api/src/work/delegation-report.ts";
import { apiHarness } from "./_helpers/api-env.ts";
import { memoryActorState } from "./_helpers/memory-actor.ts";

/**
 * Orchestration plan O2 (03.12.2026): every role hands work on from a conversation with `delegate`, never from a step
 * of a flow; at most three levels, never to itself, never back into the chain, without approval. What becomes of it
 * the platform says in the conversation it came from, without a model, at five moments, each with a choice; answers
 * of handed-on conversations wait in the bell until Ugur opens that conversation.
 */
type Turn = { content: string | null; toolCalls?: { id: string; name: string; arguments: string }[] };
const model = vi.hoisted(() => ({ script: [] as Turn[] }));
vi.mock("../apps/api/src/models/router.ts", async (original) => ({
  ...(await original<typeof import("../apps/api/src/models/router.ts")>()),
  ModelRouter: {
    load: async () => ({
      chat: async (alias: string) => {
        const turn = model.script.shift() ?? { content: "Ende." };
        return { message: { role: "assistant", ...turn }, usage: { inputTokens: 10, outputTokens: 5 }, costUsd: 0, uncachedUsd: 0, target: { provider: "test", model: alias }, priceSource: "catalog", keySource: null, attempts: [] };
      },
      chain: () => [],
      offers: () => false,
      keepsContentPrivate: () => false,
    }),
  },
}));

afterEach(() => {
  model.script.length = 0;
});

function setup() {
  const h = apiHarness({ HUB: { get: () => ({ broadcast: async () => undefined }) } });
  const threads = new Map<string, ThreadRuntime>();
  (h.env as { AGENTS: unknown }).AGENTS = {
    get: (name: string) => {
      let runtime = threads.get(name);
      if (!runtime) threads.set(name, (runtime = new ThreadRuntime(actorThread(memoryActorState().state), h.env)));
      return runtime;
    },
  };
  return { ...h, runtime: (threadId: string) => threads.get(`thread:${threadId}`)! };
}

type Message = { role: string; content: string | null; next?: { label: string; recommended?: boolean; action?: { kind: string; targetId?: string; on?: string } }[] };

const call = (name: string, args: unknown) => ({ id: `c-${name}`, name, arguments: JSON.stringify(args) });

async function conversation(h: ReturnType<typeof setup>, agentId = "chef") {
  return ((await h.request("/api/threads", { method: "POST", body: { agentId, projectId: "uguroezdamar" } })).body as { id: string }).id;
}

async function said(h: ReturnType<typeof setup>, threadId: string): Promise<Message[]> {
  const view = (await h.request(`/api/threads/${threadId}`)).body as { messages: Message[] };
  return view.messages.filter((message) => message.role === "assistant" && message.content);
}

const rowsOf = (h: ReturnType<typeof setup>) => h.db.rows<{ to_agent: string; kind: string; status: string; thread_id: string | null; task_id: string | null; depth: number; chain: string }>("SELECT * FROM delegations ORDER BY depth, created_at");
const unread = async (h: ReturnType<typeof setup>) => (await h.request("/api/delegations/unread")).body as { fromThread: string; toAgent: string }[];

describe("handing work on (orchestration plan O2)", () => {
  it("refuses oneself, more than three levels and a loop", () => {
    expect(MAX_DEPTH).toBe(3);
    expect(refusal("chef", "chef", 1, [])).toMatch(/Nicht an dich selbst/);
    expect(refusal("chef", "developer", 4, ["chef", "tech-lead", "devops"])).toMatch(/Höchstens 3 Stufen/);
    expect(refusal("devops", "chef", 3, ["chef", "tech-lead"])).toMatch(/Schleife/);
    expect(refusal("chef", "developer", 1, [])).toBeNull();
  });

  it("reports an answer with its lines, cut at a line near the limit", () => {
    expect(excerpt("1. Ja\r\n\r\n\r\n- Punkt   eins\n- Punkt zwei  ", 100)).toBe("1. Ja\n\n- Punkt eins\n- Punkt zwei");
    expect(excerpt(`Kopf\n${"a".repeat(40)}\n${"b".repeat(40)}`, 60)).toBe(`Kopf\n${"a".repeat(40)}\n…`);
    expect(excerpt("x".repeat(80), 20)).toBe(`${"x".repeat(19)}\n…`);
  });

  it("happens only in a conversation, to a role that exists, and for flows in a project", async () => {
    const h = setup();
    const from = { tenantId: "owner", agentId: "chef", threadId: "t-1", projectId: "uguroezdamar" };
    expect(await delegate(h.env, { ...from, taskId: "x" }, { role: "developer", task: "Baue den Footer neu." })).toEqual({ error: expect.stringMatching(/nur im Gespräch/) });
    expect(await delegate(h.env, from, { role: "praktikant", task: "Mach den Kaffee bitte." })).toEqual({ error: expect.stringMatching(/gibt es nicht/) });
    expect(await delegate(h.env, { ...from, projectId: "" }, { role: "developer", task: "Baue den Footer neu." })).toEqual({ error: expect.stringMatching(/arbeitet in einem Projekt/) });
    expect(await rowsOf(h)).toEqual([]);
  });

  it("gives a role without a flow a conversation, says it after the run and reports the first answer to the bell", async () => {
    const h = setup();
    const chef = await conversation(h);
    model.script.push(
      { content: null, toolCalls: [call("delegate", { role: "tech-lead", task: "Prüf bitte, ob wir die Suche mit Postgres-Volltext bauen können." })] },
      { content: "Der Tech Lead schaut sich das an." },
    );
    await h.request(`/api/threads/${chef}/chat`, { method: "POST", body: { text: "Geht Volltextsuche?" } });
    await h.runtime(chef).alarm();

    const [row] = await rowsOf(h);
    expect(row).toMatchObject({ to_agent: "tech-lead", kind: "conversation", status: "running", depth: 1, chain: JSON.stringify(["chef"]) });
    // The note waited for the Assistent's own answer and follows it, with the way into the new conversation.
    const before = await said(h, chef);
    expect(before.map((message) => message.content)).toEqual(["Der Tech Lead schaut sich das an.", expect.stringMatching(/→ Tech Lead: .*hat übernommen\./)]);
    expect(before.at(-1)?.next).toEqual([{ label: "Verlauf ansehen", recommended: true, action: { kind: "conversation", projectId: "uguroezdamar", targetId: row!.thread_id } }]);

    model.script.push({ content: "Ja, mit tsvector und einem GIN-Index." });
    await h.runtime(row!.thread_id!).alarm();
    expect((await rowsOf(h))[0]).toMatchObject({ status: "answered" });
    expect(await unread(h)).toEqual([expect.objectContaining({ fromThread: chef, toAgent: "tech-lead" })]);

    // Opening the conversation reads the answer: off the bell; a later answer of the role is not reported again.
    const after = await said(h, chef);
    expect(after.at(-1)?.content).toMatch(/Tech Lead antwortet auf .*\n\nJa, mit tsvector/);
    expect(after.at(-1)?.next?.[0]).toMatchObject({ label: "Gespräch öffnen", action: { kind: "conversation", targetId: row!.thread_id } });
    expect(await unread(h)).toEqual([]);
    model.script.push({ content: "Noch ein Nachtrag." });
    await h.request(`/api/threads/${row!.thread_id}/chat`, { method: "POST", body: { text: "Und Umlaute?" } });
    await h.runtime(row!.thread_id!).alarm();
    expect((await said(h, chef)).length).toBe(after.length);
  });

  it("refuses to hand work back into the chain from a handed-on conversation", async () => {
    const h = setup();
    const chef = await conversation(h);
    const first = await delegate(h.env, { tenantId: "owner", agentId: "chef", threadId: chef, projectId: "uguroezdamar" }, { role: "tech-lead", task: "Schätz bitte die Suche ab." });
    if ("error" in first) throw new Error(first.error);
    const back = await delegate(h.env, { tenantId: "owner", agentId: "tech-lead", threadId: first.threadId!, projectId: "uguroezdamar" }, { role: "chef", task: "Frag Ugur nach dem Budget." });
    expect(back).toEqual({ error: expect.stringMatching(/Schleife/) });
    const on = await delegate(h.env, { tenantId: "owner", agentId: "tech-lead", threadId: first.threadId!, projectId: "uguroezdamar" }, { role: "devops", task: "Prüf, ob die Datenbank tsvector kann." });
    expect(on).toMatchObject({ to: "devops", kind: "conversation" });
    expect((await rowsOf(h)).map((row) => [row.to_agent, row.depth, row.chain])).toEqual([
      ["tech-lead", 1, JSON.stringify(["chef"])],
      ["devops", 2, JSON.stringify(["chef", "tech-lead"])],
    ]);
  });

  it("starts a quick job for the developer and says each moment once, with the choice that fits", async () => {
    const h = setup();
    const chef = await conversation(h);
    const done = await delegate(h.env, { tenantId: "owner", agentId: "chef", threadId: chef, projectId: "uguroezdamar" }, { role: "developer", task: "Tippfehler „Impresum“ im Footer beheben.", quick: true });
    if ("error" in done) throw new Error(done.error);
    expect(done).toMatchObject({ to: "developer", kind: "quick" });
    expect(await h.db.prepare("SELECT kind, status FROM workflow_runs WHERE task_id = ?").bind(done.taskId).first()).toEqual({ kind: "quick", status: "running" });
    expect((await said(h, chef)).at(-1)?.content).toMatch(/→ Entwickler: .*hat übernommen\./);

    // The pull request grew too big: Ugur decides in the Assistent's conversation, the team ticket recommended.
    const step = await h.db.prepare("SELECT thread_id FROM workflow_steps WHERE status = 'running'").first<{ thread_id: string }>();
    await h.db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES ('ap-1', 'owner', 'developer', ?, 'repo_open_pull_request', '{}', 'approved')").bind(step!.thread_id).run();
    await h.db.prepare("INSERT INTO events (tenant_id, agent_id, thread_id, task_id, type, data) VALUES ('owner', 'developer', ?, ?, 'code_verified', ?)")
      .bind(step!.thread_id, done.taskId, JSON.stringify({ way: "node", state: "passed", ref: "agent/x", commit: "a".repeat(40) })).run();
    for (const [from, type, to] of [[`task:${done.taskId}`, "committed", "commit:abc"], ...["a.ts", "b.ts", "c.ts", "d.ts"].map((file) => ["commit:abc", "touches", `file:${file}`])]) {
      await h.db.prepare("INSERT INTO graph_edges (tenant_id, project_id, from_id, type, to_id, origin) VALUES ('owner', 'uguroezdamar', ?, ?, ?, 'test')").bind(from, type, to).run();
    }
    await stepFinished(h.env, { tenantId: "owner", threadId: step!.thread_id, outcome: "done", output: "PR #7 offen." });
    const stuck = (await said(h, chef)).at(-1);
    expect(stuck?.content).toMatch(/^Entwickler: Größer als ein Schnellauftrag/);
    expect(stuck?.next?.map((option) => [option.label, option.action?.kind, option.action?.on])).toEqual([
      ["Als Team-Ticket weiter", "team", undefined],
      ["Ansehen", "unblock", "ticket"],
      ["Abbrechen", "cancel", "ticket"],
    ]);
    expect(stuck?.next?.[0]).toMatchObject({ recommended: true, action: { targetId: done.taskId } });
    expect((await rowsOf(h))[0]).toMatchObject({ status: "waiting" });

    // The same moment is not said twice.
    const count = (await said(h, chef)).length;
    await h.request(`/api/tasks/${done.taskId}/delivery/cancel`, { method: "POST" });
    const end = await said(h, chef);
    expect(end.length).toBe(count + 1);
    expect(end.at(-1)?.content).toMatch(/wurde abgebrochen\./);
    expect((await rowsOf(h))[0]).toMatchObject({ status: "cancelled" });
  });
});
