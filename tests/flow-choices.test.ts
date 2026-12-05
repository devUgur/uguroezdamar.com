import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeOptions, optionsFromSituation } from "../apps/api/src/work/choices.ts";
import { ThreadRuntime } from "../apps/api/src/runtime/thread-runtime.ts";
import { actorThread } from "../apps/api/src/runtime/thread-store.ts";
import { apiHarness } from "./_helpers/api-env.ts";
import { memoryActorState } from "./_helpers/memory-actor.ts";

/**
 * Flow plan K4 (03.12.2026): the owner wants to stay in a flow, choosing A, B, C or writing his own, instead of reading
 * an open question at the end of every answer. An agent offers the choice with `offer_choices` in the same turn as its
 * answer (no extra model round); when it read the situation and offered nothing, the platform's next steps stand there.
 */
type Turn = { content: string | null; toolCalls?: { id: string; name: string; arguments: string }[] };
const model = vi.hoisted(() => ({ aliases: [] as string[], script: [] as Turn[], talk: false }));
vi.mock("../apps/api/src/models/router.ts", async (original) => ({
  ...(await original<typeof import("../apps/api/src/models/router.ts")>()),
  ModelRouter: {
    load: async () => ({
      chat: async (alias: string) => {
        model.aliases.push(alias);
        const turn = model.script.shift() ?? { content: "Ende." };
        return { message: { role: "assistant", ...turn }, usage: { inputTokens: 10, outputTokens: 5 }, costUsd: 0, uncachedUsd: 0, target: { provider: "test", model: alias }, priceSource: "catalog", keySource: null, attempts: [] };
      },
      chain: () => (model.talk ? [{ provider: "test", providerLabel: "Test", model: "talk", available: true }] : []),
      offers: () => false,
      keepsContentPrivate: () => false,
    }),
  },
}));

afterEach(() => {
  model.aliases.length = 0;
  model.script.length = 0;
  model.talk = false;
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

type Answer = { role: string; content: string | null; nextQuestion?: string; next?: { label: string; detail?: string; recommended?: boolean; action?: { kind: string; on?: string } }[] };

async function say(h: ReturnType<typeof setup>, text: string): Promise<Answer> {
  const threadId = ((await h.request("/api/threads", { method: "POST", body: { agentId: "developer" } })).body as { id: string }).id;
  await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text } });
  await h.runtime(threadId).alarm();
  const view = (await h.request(`/api/threads/${threadId}`)).body as { messages: Answer[] };
  return view.messages.filter((message) => message.role === "assistant" && message.content).at(-1)!;
}

const call = (name: string, args: unknown) => ({ id: `c-${name}`, name, arguments: JSON.stringify(args) });

describe("the choice under an answer (flow plan K4)", () => {
  it("keeps two to five distinct options and marks exactly one as recommended", () => {
    expect(normalizeOptions([{ label: " A " }, { label: "a" }])).toEqual([]);
    expect(normalizeOptions([{ label: "Eins" }, { label: "Zwei", recommended: true }, { label: "Drei", recommended: true }])).toEqual([{ label: "Eins" }, { label: "Zwei", recommended: true }, { label: "Drei" }]);
    expect(normalizeOptions(["1", "2", "3", "4", "5", "6"].map((label) => ({ label })))).toHaveLength(5);
    expect(optionsFromSituation([{ kind: "start_sprint", label: "Sprint starten", projectId: "p", targetId: "s" }, { kind: "plan", label: "Planen", projectId: "p" }])).toEqual([
      { label: "Sprint starten", recommended: true, action: { kind: "start_sprint", projectId: "p", targetId: "s" } },
      { label: "Planen", action: { kind: "plan", projectId: "p" } },
    ]);
  });

  it("ends the turn with the answer and its choice, without another model round, also from the talk model", async () => {
    const h = setup();
    model.talk = true;
    model.script.push({ content: "Zwei Wege:", toolCalls: [call("offer_choices", { options: [{ label: "Login bauen" }, { label: "Erst planen", recommended: true }] })] });
    const answer = await say(h, "Was jetzt?");
    expect(model.aliases).toEqual(["talk"]);
    expect(answer.content).toBe("Zwei Wege:");
    expect(answer.next).toEqual([{ label: "Login bauen" }, { label: "Erst planen", recommended: true }]);
  });

  it("puts the situation's next steps under the answer when the agent read it and offered nothing", async () => {
    const h = setup();
    await h.db.exec("UPDATE projects SET goal_at = NULL WHERE id = 'uguroezdamar'");
    model.script.push({ content: null, toolCalls: [call("situation", {})] }, { content: "Im Projekt fehlt das Ziel." });
    const answer = await say(h, "Was sollen wir jetzt machen");
    expect(model.aliases).toEqual(["coder", "coder"]);
    expect(answer.next?.[0]).toMatchObject({ recommended: true, action: { kind: "goal" } });
    expect(answer.next?.length).toBeGreaterThanOrEqual(2);
  });

  it("checks an agent's actions against the data and says what each target is, so a click opens the right place", async () => {
    const h = setup();
    await h.db.exec(`
      INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('ziel', 'owner', 'uguroezdamar', 'Ziel', 'in_progress', 'initiative'), ('t1', 'owner', 'uguroezdamar', 'Login', 'ready', 'task');
      INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES ('wr', 'owner', 'ziel', 'uguroezdamar', 'onboarding', 'awaiting_acceptance', 'goal', 'test');
    `);
    const options = [
      { label: "Ziel abnehmen", detail: "PRODUCT.md liegt bereit.", recommended: true, action: { kind: "accept", project: "uguroezdamar", target: "ziel" } },
      { label: "Login starten", action: { kind: "start_task", project: "uguroezdamar", target: "t1" } },
    ];
    model.script.push({ content: "Das Ziel ist fertig.", toolCalls: [call("offer_choices", { question: "Wie weiter?", options })] });
    const answer = await say(h, "Stand?");
    expect(answer.nextQuestion).toBe("Wie weiter?");
    expect(answer.next).toEqual([
      { label: "Ziel abnehmen", detail: "PRODUCT.md liegt bereit.", recommended: true, action: { kind: "accept", projectId: "uguroezdamar", targetId: "ziel", on: "goal" } },
      { label: "Login starten", action: { kind: "start_task", projectId: "uguroezdamar", targetId: "t1", on: "ticket" } },
    ]);
  });

  it("refuses an action whose target is not what the kind acts on, and the agent offers again", async () => {
    const h = setup();
    await h.db.exec("INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('ini', 'owner', 'uguroezdamar', 'Shop', 'in_progress', 'initiative')");
    const wrong = [{ label: "Starten", action: { kind: "start_task", project: "uguroezdamar", target: "ini" } }, { label: "Reden" }];
    model.script.push({ content: "Los?", toolCalls: [call("offer_choices", { options: wrong })] }, { content: "Los?", toolCalls: [call("offer_choices", { options: [{ label: "Planen", action: { kind: "plan", project: "uguroezdamar" } }, { label: "Reden" }] })] });
    const answer = await say(h, "Was jetzt?");
    expect(model.aliases).toHaveLength(2);
    expect(answer.next?.[0]).toMatchObject({ label: "Planen", action: { kind: "plan", projectId: "uguroezdamar" } });
  });

  it("keeps the answer that stood beside a refused choice, once, when the corrected call comes without text (dev, 05.12.2026)", async () => {
    const h = setup();
    await h.db.exec("INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('ini', 'owner', 'uguroezdamar', 'Shop', 'in_progress', 'initiative')");
    const wrong = [{ label: "Starten", action: { kind: "start_task", project: "uguroezdamar", target: "ini" } }, { label: "Reden" }];
    const right = [{ label: "Planen", action: { kind: "plan", project: "uguroezdamar" } }, { label: "Reden" }];
    model.script.push({ content: "Zwei Lieferungen warten auf dich.", toolCalls: [call("offer_choices", { options: wrong })] }, { content: null, toolCalls: [call("offer_choices", { options: right })] });
    const threadId = ((await h.request("/api/threads", { method: "POST", body: { agentId: "developer" } })).body as { id: string }).id;
    await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Was jetzt?" } });
    await h.runtime(threadId).alarm();
    const answers = ((await h.request(`/api/threads/${threadId}`)).body as { messages: Answer[] }).messages.filter((message) => message.role === "assistant" && message.content);
    expect(answers.map((message) => message.content)).toEqual(["Zwei Lieferungen warten auf dich."]);
    expect(answers[0]?.next?.[0]).toMatchObject({ label: "Planen" });
  });

  it("writes the answer once when the corrected call repeats it, and gives the choice up after two more rounds", async () => {
    const h = setup();
    await h.db.exec("INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('ini', 'owner', 'uguroezdamar', 'Shop', 'in_progress', 'initiative')");
    const wrong = { content: "Los?", toolCalls: [call("offer_choices", { options: [{ label: "Starten", action: { kind: "start_task", project: "uguroezdamar", target: "ini" } }, { label: "Reden" }] })] };
    model.script.push(wrong, wrong, wrong, wrong);
    const threadId = ((await h.request("/api/threads", { method: "POST", body: { agentId: "developer" } })).body as { id: string }).id;
    await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Was jetzt?" } });
    await h.runtime(threadId).alarm();
    const answers = ((await h.request(`/api/threads/${threadId}`)).body as { messages: Answer[] }).messages.filter((message) => message.role === "assistant" && message.content);
    expect(model.aliases).toHaveLength(3);
    expect(answers.map((message) => message.content)).toEqual(["Los?"]);
    expect(answers[0]?.next).toBeUndefined();
  });
});
