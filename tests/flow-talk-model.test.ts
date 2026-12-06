import { afterEach, describe, expect, it, vi } from "vitest";
import { ThreadRuntime } from "../apps/api/src/runtime/thread-runtime.ts";
import { actorThread } from "../apps/api/src/runtime/thread-store.ts";
import { apiHarness } from "./_helpers/api-env.ts";
import { memoryActorState } from "./_helpers/memory-actor.ts";

/**
 * Flow plan K2 (03.12.2026): the owner said "Rede mal" and DeepSeek V4 Pro answered, the strong model of the role, for a
 * greeting. A conversation's first step now goes to the talk model. Its answer counts only when it is plain text; when
 * it wants a tool, the role's model takes the step from the start, so the small model never calls a tool.
 */
const model = vi.hoisted(() => ({
  calls: [] as { alias: string; pinned?: unknown; preferred?: unknown }[],
  /** What the talk model does: answer with text, or reach for a tool. */
  talk: "text" as "text" | "tool",
}));
vi.mock("../apps/api/src/models/router.ts", async (original) => ({
  ...(await original<typeof import("../apps/api/src/models/router.ts")>()),
  ModelRouter: {
    load: async () => ({
      chat: async (alias: string, _request: unknown, options: { pinned?: unknown; preferred?: unknown; onDelta?: (text: string) => void }) => {
        model.calls.push({ alias, pinned: options.pinned, preferred: options.preferred });
        const usage = { inputTokens: 100, outputTokens: 10 };
        const done = (provider: string, name: string, message: Record<string, unknown>) => ({ message, usage, costUsd: 0.0001, uncachedUsd: 0.0001, target: { provider, model: name }, priceSource: "catalog", keySource: null, attempts: [] });
        if (alias === "talk") {
          options.onDelta?.("Moin");
          return model.talk === "text"
            ? done("deepseek", "deepseek-flash", { role: "assistant", content: "Moin! Was steht an?" })
            : done("deepseek", "deepseek-flash", { role: "assistant", content: "Moin", toolCalls: [{ id: "c1", name: "team_status", arguments: "{}" }] });
        }
        options.onDelta?.("Stark");
        return done("anthropic", "claude-sonnet-5-5", { role: "assistant", content: "Antwort des starken Modells." });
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
  expect(created.status).toBe(201);
  const threadId = (created.body as { id: string }).id;
  expect((await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text } })).status).toBe(200);
  await h.runtime(threadId).alarm();
  const view = (await h.request(`/api/threads/${threadId}`)).body as { messages: { role: string; content: string | null }[] };
  return view.messages.filter((message) => message.role === "assistant").at(-1)?.content ?? "";
}

describe("talking is cheap, working is strong (flow plan K2)", () => {
  it("answers a greeting with the talk model alone, without the role's model or the employee's choice", async () => {
    const h = setup();
    expect(await say(h, "Rede mal")).toBe("Moin! Was steht an?");
    expect(model.calls).toEqual([{ alias: "talk", pinned: undefined, preferred: undefined }]);
  });

  it("hands the step to the role's model when the talk model reaches for a tool", async () => {
    const h = setup();
    model.talk = "tool";
    expect(await say(h, "Was machst du gerade?")).toBe("Antwort des starken Modells.");
    expect(model.calls.map((call) => call.alias)).toEqual(["talk", "coder"]);
  });
});
