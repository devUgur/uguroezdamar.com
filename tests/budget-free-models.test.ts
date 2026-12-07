import { afterEach, describe, expect, it, vi } from "vitest";
import { ThreadRuntime } from "../apps/api/src/runtime/thread-runtime.ts";
import { actorThread } from "../apps/api/src/runtime/thread-store.ts";
import { recordModelCall } from "../apps/api/src/usage/ledger.ts";
import { apiHarness } from "./_helpers/api-env.ts";
import { memoryActorState } from "./_helpers/memory-actor.ts";

/**
 * 08.12.2026: the developer's daily budget was spent and the run stopped ("Ich mache morgen weiter"). A spent day of the
 * agent, the project or the tenant now leaves the agent the free models only (models/router.ts, freeOnly), so it goes on
 * without spending more. A ticket at its own limit still stops.
 */
const model = vi.hoisted(() => ({ calls: [] as { alias: string; freeOnly?: boolean }[] }));
vi.mock("../apps/api/src/models/router.ts", async (original) => ({
  ...(await original<typeof import("../apps/api/src/models/router.ts")>()),
  ModelRouter: {
    load: async () => ({
      chat: async (alias: string, _request: unknown, options: { freeOnly?: boolean }) => {
        model.calls.push({ alias, freeOnly: options.freeOnly });
        const usage = { inputTokens: 100, outputTokens: 10 };
        return { message: { role: "assistant", content: "Weiter geht's." }, usage, costUsd: 0, uncachedUsd: 0, target: { provider: "openrouter", model: "qwen/qwen3-235b-a22b:free" }, priceSource: "free", keySource: null, attempts: [] };
      },
      chain: () => [],
      offers: () => false,
      keepsContentPrivate: () => false,
    }),
  },
}));

afterEach(() => {
  model.calls.length = 0;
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

async function say(h: ReturnType<typeof setup>, text: string) {
  const created = await h.request("/api/threads", { method: "POST", body: { agentId: "developer" } });
  const threadId = (created.body as { id: string }).id;
  expect((await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text } })).status).toBe(200);
  await h.runtime(threadId).alarm();
  const view = (await h.request(`/api/threads/${threadId}`)).body as { messages: { role: string; content: string | null }[] };
  const events = await h.db.prepare("SELECT type, data FROM events WHERE thread_id = ? ORDER BY id").bind(threadId).all<{ type: string; data: string }>();
  return { answer: view.messages.filter((message) => message.role === "assistant").at(-1)?.content ?? "", events: events.results };
}

describe("a spent budget leaves the free models", () => {
  it("pays as usual while there is budget", async () => {
    const h = setup();
    const { answer, events } = await say(h, "Bau das");
    expect(answer).toBe("Weiter geht's.");
    expect(model.calls.every((call) => !call.freeOnly)).toBe(true);
    expect(events.some((event) => event.type === "budget_free")).toBe(false);
  });

  it("goes on with free models only when the agent's day is spent, and says so once", async () => {
    const h = setup();
    await recordModelCall(h.env, { tenantId: "owner", agentId: "developer", projectId: "uguroezdamar", provider: "deepseek", model: "deepseek-chat", status: "ok", costUsd: 120 });
    const { answer, events } = await say(h, "Bau das");
    expect(answer).toBe("Weiter geht's.");
    expect(model.calls.length).toBeGreaterThan(0);
    expect(model.calls.every((call) => call.freeOnly === true)).toBe(true);
    const notes = events.filter((event) => event.type === "budget_free");
    expect(notes).toHaveLength(1);
    expect(JSON.parse(notes[0]!.data)).toMatchObject({ text: expect.stringContaining("kostenlosen Modellen") });
    expect(events.some((event) => event.type === "budget_blocked")).toBe(false);
  });
});
