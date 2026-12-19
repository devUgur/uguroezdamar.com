import { afterEach, describe, expect, it, vi } from "vitest";
import { SET_LIVE_VIEWERS } from "../apps/api/src/live/presence.ts";
import type { ChatMessage } from "../apps/api/src/models/port.ts";
import { voiceTurn } from "../apps/api/src/runtime/port.ts";
import { ThreadRuntime } from "../apps/api/src/runtime/thread-runtime.ts";
import { actorThread } from "../apps/api/src/runtime/thread-store.ts";
import { interjectionNote, voiceRule } from "../apps/api/src/tools/team.ts";
import { apiHarness } from "./_helpers/api-env.ts";
import { memoryActorState } from "./_helpers/memory-actor.ts";

/**
 * A spoken conversation (docs/architecture/agent-voice.md, "Menschlicher sprechen"): the agent is told that it is heard,
 * not read; its first words go out while they are written; and what the owner says into a run reaches it at its next
 * step, with where he cut it off.
 */
const model = vi.hoisted(() => ({
  calls: [] as { alias: string; messages: { role: string; content: string | null }[]; heard: boolean }[],
  /** What the talk model does: answer with text, or announce and reach for a tool. */
  talk: "text" as "text" | "tool",
  /** What the role's model does, call by call; the last one repeats. */
  role: [] as ("text" | "tool" | "aside")[],
  /** Runs inside the role's model call, as the owner speaking into the run. */
  during: null as (() => Promise<void>) | null,
}));
vi.mock("../apps/api/src/models/router.ts", async (original) => ({
  ...(await original<typeof import("../apps/api/src/models/router.ts")>()),
  ModelRouter: {
    load: async () => ({
      chat: async (alias: string, request: { messages: ChatMessage[] }, options: { onDelta?: (text: string) => void }) => {
        const heard = { value: false };
        const say = (text: string) => {
          options.onDelta?.(text);
          heard.value = true;
        };
        const call = { alias, messages: request.messages.map((message) => ({ role: message.role, content: message.content })), heard: false };
        model.calls.push(call);
        const usage = { inputTokens: 100, outputTokens: 10 };
        const done = (message: Record<string, unknown>) => ({ message, usage, costUsd: 0.0001, uncachedUsd: 0.0001, target: { provider: "deepseek", model: "deepseek-flash" }, priceSource: "catalog", keySource: null, attempts: [] });
        if (alias === "talk") {
          say("Moin, ich schau kurz nach.");
          return model.talk === "text"
            ? done({ role: "assistant", content: "Moin, ich schau kurz nach." })
            : done({ role: "assistant", content: "Moin, ich schau kurz nach.", toolCalls: [{ id: "c0", name: "team_status", arguments: "{}" }] });
        }
        const turn = model.role.length > 1 ? model.role.shift() : model.role[0];
        const during = model.during;
        model.during = null;
        await during?.();
        if (turn === "aside") return done({ role: "assistant", content: "Ich seh mal in die Tickets.", toolCalls: [{ id: `c${model.calls.length}`, name: "team_status", arguments: "{}" }] });
        if (turn === "tool") return done({ role: "assistant", content: null, toolCalls: [{ id: `c${model.calls.length}`, name: "team_status", arguments: "{}" }] });
        say("Stark");
        return done({ role: "assistant", content: "Antwort des starken Modells." });
      },
      chain: () => [{ provider: "deepseek", providerLabel: "DeepSeek", model: "deepseek-flash", available: true }],
      offers: () => false,
      keepsContentPrivate: () => false,
    }),
  },
}));

afterEach(() => {
  model.calls.length = 0;
  model.talk = "text";
  model.role = [];
  model.during = null;
});

function setup() {
  const live: string[] = [];
  const h = apiHarness({ HUB: { get: () => ({ broadcast: async (message: unknown) => void live.push(JSON.stringify(message)) }) } });
  const threads = new Map<string, ThreadRuntime>();
  (h.env as { AGENTS: unknown }).AGENTS = {
    get: (name: string) => {
      let runtime = threads.get(name);
      if (!runtime) threads.set(name, (runtime = new ThreadRuntime(actorThread(memoryActorState().state), h.env)));
      return runtime;
    },
  };
  return { ...h, live, runtime: (threadId: string) => threads.get(`thread:${threadId}`)! };
}

async function thread(h: ReturnType<typeof setup>) {
  // Someone has the Office open: what is written goes out live.
  await h.env.DB.prepare(SET_LIVE_VIEWERS).bind("main", 1, 1).run();
  const created = await h.request("/api/threads", { method: "POST", body: { agentId: "developer" } });
  expect(created.status).toBe(201);
  return (created.body as { id: string }).id;
}

async function say(h: ReturnType<typeof setup>, threadId: string, body: Record<string, unknown>) {
  expect((await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body })).status).toBe(200);
  await h.runtime(threadId).alarm();
}

const system = (call: (typeof model.calls)[number] | undefined) => call?.messages.find((message) => message.role === "system")?.content ?? "";
const users = (call: (typeof model.calls)[number] | undefined) => (call?.messages ?? []).filter((message) => message.role === "user").map((message) => message.content ?? "");

describe("a spoken turn", () => {
  it("is one only when the Office says so, and carries where the owner cut the voice off", () => {
    expect(voiceTurn({})).toEqual({});
    expect(voiceTurn({ spoken: "true", cutOff: "x" })).toEqual({});
    expect(voiceTurn({ spoken: true })).toEqual({ voice: {} });
    expect(voiceTurn({ spoken: true, cutOff: "  Der Build ist grün.  " })).toEqual({ voice: { cutOff: "Der Build ist grün." } });
    expect(voiceTurn({ spoken: true, cutOff: "" })).toEqual({ voice: { cutOff: "" } });
    expect(voiceTurn({ spoken: true, cutOff: 7 })).toEqual({ voice: {} });
    expect(voiceTurn({ spoken: true, cutOff: "a".repeat(900) }).voice?.cutOff).toHaveLength(300);
  });

  it("tells the agent that it is heard, and no longer once the owner types again", async () => {
    const h = setup();
    const threadId = await thread(h);
    await say(h, threadId, { text: "Rede mal", spoken: true });
    expect(system(model.calls[0])).toContain(voiceRule());

    await say(h, threadId, { text: "Und jetzt getippt" });
    expect(system(model.calls.at(-1))).not.toContain(voiceRule());
  });

  it("streams a typed conversation's talk model, and withdraws its words when the role's model takes the step", async () => {
    const h = setup();
    const threadId = await thread(h);
    model.talk = "tool";
    model.role = ["text"];
    await say(h, threadId, { text: "Was machst du gerade?" });
    expect(model.calls.map((call) => call.alias)).toEqual(["talk", "coder"]);
    expect(system(model.calls[0])).not.toContain(voiceRule());
    const live = h.live.join("\n");
    // The announcement streamed, then a reset withdraws it, then the role's model streams its own words.
    const said = live.indexOf("Moin, ich schau kurz nach.");
    const reset = live.indexOf('\\"reset\\":true');
    expect(said).toBeGreaterThanOrEqual(0);
    expect(reset).toBeGreaterThan(said);
    expect(live.indexOf("Stark", reset)).toBeGreaterThan(reset);
  });

  it("says the talk model's first words at once, and the role's model works without saying its own", async () => {
    const h = setup();
    const threadId = await thread(h);
    model.talk = "tool";
    model.role = ["text"];
    await say(h, threadId, { text: "Was machst du gerade?", spoken: true });
    expect(model.calls.map((call) => call.alias)).toEqual(["talk", "coder"]);
    const live = h.live.join("\n");
    expect(live).toContain("Moin, ich schau kurz nach.");
    expect(live).not.toContain("Stark");
    // What it answers is stored and reaches the Office as the message.
    expect(live).toContain("Antwort des starken Modells.");
  });

  it("keeps one wording of the announcement: what was said, not what the role's model wrote unheard", async () => {
    const h = setup();
    const threadId = await thread(h);
    model.talk = "tool";
    model.role = ["aside", "text"];
    await say(h, threadId, { text: "Was machst du gerade?", spoken: true });
    const view = (await h.request(`/api/threads/${threadId}`)).body as { messages: { role: string; content: string | null }[] };
    const written = view.messages.filter((message) => message.role === "assistant").map((message) => message.content);
    expect(written).toEqual(["Moin, ich schau kurz nach.", "Antwort des starken Modells."]);
    expect(h.live.join("\n")).not.toContain("Ich seh mal in die Tickets.");
  });

  it("hands what the owner says into a run to the agent at its next step, with where he cut it off", async () => {
    const h = setup();
    const threadId = await thread(h);
    model.talk = "tool";
    model.role = ["tool", "text"];
    // While the role's model is at its first step, the owner speaks into it.
    model.during = async () => {
      const said = await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Nein, den von gestern", spoken: true, cutOff: "Moin, ich schau" } });
      expect(said.status).toBe(200);
      expect(said.body).toMatchObject({ busy: true });
    };
    await say(h, threadId, { text: "Wie weit ist der Build?", spoken: true });

    const next = model.calls.at(-1);
    expect(users(next).slice(-2)).toEqual(["Nein, den von gestern", interjectionNote("Moin, ich schau")]);
    // One run answered both; nothing waits for another one.
    const view = (await h.request(`/api/threads/${threadId}`)).body as { messages: { role: string; content: string | null }[] };
    const stored = view.messages.filter((message) => message.role === "user").map((message) => message.content);
    expect(stored).toEqual(["Wie weit ist der Build?", "Nein, den von gestern"]);
    expect(view.messages.some((message) => message.content?.includes("Hinweis der Plattform"))).toBe(false);
    const calls = model.calls.length;
    await h.runtime(threadId).alarm();
    expect(model.calls).toHaveLength(calls);
  });

  it("tells the agent of an interruption that came after it had finished writing", async () => {
    const h = setup();
    const threadId = await thread(h);
    await say(h, threadId, { text: "Rede mal", spoken: true });
    expect(users(model.calls[0]).some((text) => text.includes("Hinweis der Plattform"))).toBe(false);

    await say(h, threadId, { text: "Stopp, anders", spoken: true, cutOff: "Moin, ich" });
    expect(users(model.calls.at(-1)).slice(-2)).toEqual(["Stopp, anders", interjectionNote("Moin, ich")]);

    // The note is for that one step.
    await say(h, threadId, { text: "Danke", spoken: true });
    expect(users(model.calls.at(-1)).some((text) => text.includes("Hinweis der Plattform"))).toBe(false);
  });

  it("keeps a typed message into a run where it was: it waits for the run to end", async () => {
    const h = setup();
    const threadId = await thread(h);
    model.talk = "tool";
    model.role = ["tool", "text"];
    model.during = async () => void (await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Getippt dazwischen" } }));
    await say(h, threadId, { text: "Wie weit ist der Build?" });
    const during = model.calls.filter((call) => call.alias === "coder")[1];
    expect(users(during)).not.toContain("Getippt dazwischen");
  });
});
