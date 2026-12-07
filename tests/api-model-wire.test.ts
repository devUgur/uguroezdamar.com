import { describe, expect, it, vi } from "vitest";
import { shortId } from "../apps/api/src/models/openai-compatible.ts";

describe("tool-call ids for Mistral models", () => {
  it("always yields nine letters or digits, the only form Mistral accepts", () => {
    for (const id of ["2873807_0", "call_1767000000000_0", "x", "call_a1b2c3d4-e5f6-7890-abcd-ef1234567890", ""]) {
      expect(shortId(id)).toMatch(/^[a-z0-9]{9}$/);
    }
  });

  it("maps equal ids to equal results and different ids apart, so a call still matches its result", () => {
    expect(shortId("call_1_0")).toBe(shortId("call_1_0"));
    const ids = Array.from({ length: 500 }, (_, index) => `call_${1_767_000_000_000 + index}_${index % 3}`);
    expect(new Set(ids.map(shortId)).size).toBe(ids.length);
  });
});

describe("warming up a Modal model", () => {
  it("sends a health request to the model's own endpoint and ignores the cut-off", async () => {
    const { ModelRouter } = await import("../apps/api/src/models/router.ts");
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => { urls.push(String(input)); throw new DOMException("aborted", "AbortError"); }));
    const env = { CONFIG: { get: async () => null }, MODAL_ENABLED: "true", MODAL_LLM_API_KEY: "k" } as unknown as import("../apps/api/src/env.ts").Env;
    const router = await ModelRouter.load(env);
    await expect(router.warmUp({ provider: "modal", model: "mistralai/Ministral-3-8B-Instruct-2512" })).resolves.toBeUndefined();
    expect(urls).toEqual(["https://ugur44ist--uguroezdamar-llm-ministral.us-east.modal.run/health"]);
    vi.unstubAllGlobals();
  });
});

describe("an empty answer", () => {
  it("asks the same model once more before giving up on it", async () => {
    const { ModelRouter } = await import("../apps/api/src/models/router.ts");
    let calls = 0;
    const stream = (text: string) => new Response(`data: ${JSON.stringify({ choices: [{ delta: text ? { content: text } : {} }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
    const bodies: { max_tokens?: number }[] = [];
    const thinking = new Response(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "hm" }, finish_reason: "length" }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as { max_tokens?: number });
      return calls++ === 0 ? thinking : stream("Hallo");
    }));
    const env = { CONFIG: { get: async () => null }, DEEPSEEK_API_KEY: "k", MODEL_VIA_GATEWAY: "false" } as unknown as import("../apps/api/src/env.ts").Env;
    const router = await ModelRouter.load(env);
    const result = await router.chat("coder", { messages: [{ role: "user", content: "Hi" }], maxTokens: 8192 }, { preferred: { provider: "deepseek", model: "deepseek-v4-pro" }, onDelta: () => undefined });
    expect(result.attempts[0]).toContain("finish=length, reasoning=2");
    expect(result.attempts[0]).toContain("erneut");
    // The limit went to thinking: the second try gets three times the room.
    expect(bodies.map((body) => body.max_tokens)).toEqual([8192, 24576]);
    expect(result.attempts.at(-1)).toBe("deepseek/deepseek-v4-pro: ok");
    expect(calls).toBe(2);
    vi.unstubAllGlobals();
  });
});

describe("what a thinking model wants back (07.12.2026)", () => {
  it("returns Gemini's thought signature with its tool call, and a stand-in for a call another model made", async () => {
    const { fromWire, SKIP_SIGNATURE, toWire } = await import("../apps/api/src/models/openai-compatible.ts");
    const answer = fromWire({ role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "repo_read_file", arguments: "{}" }, extra_content: { google: { thought_signature: "sig-1" } } }] }, "gemini");
    expect(answer.raw).toEqual({ provider: "gemini", content: { extras: { c1: { google: { thought_signature: "sig-1" } } } } });
    expect(toWire(answer, undefined, "gemini", true).tool_calls).toEqual([{ id: "c1", type: "function", function: { name: "repo_read_file", arguments: "{}" }, extra_content: { google: { thought_signature: "sig-1" } } }]);
    // Made by another model: Gemini would refuse it without any signature.
    const foreign = { role: "assistant" as const, content: null, toolCalls: [{ id: "a", name: "x", arguments: "{}" }, { id: "b", name: "y", arguments: "{}" }] };
    expect((toWire(foreign, undefined, "gemini", true).tool_calls as { extra_content?: unknown }[]).map((call) => call.extra_content)).toEqual([{ google: { thought_signature: SKIP_SIGNATURE } }, undefined]);
    // Other providers get neither the signature nor the stand-in.
    expect(toWire(answer, undefined, "deepseek", false).tool_calls).toEqual([{ id: "c1", type: "function", function: { name: "repo_read_file", arguments: "{}" } }]);
  });

  it("keeps DeepSeek's reasoning of a streamed tool call and sends it back", async () => {
    const { ModelRouter } = await import("../apps/api/src/models/router.ts");
    const { toWire } = await import("../apps/api/src/models/openai-compatible.ts");
    const chunks = [{ choices: [{ delta: { reasoning_content: "Erst lesen, " } }] }, { choices: [{ delta: { reasoning_content: "dann ändern." } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, id: "t1", function: { name: "repo_read_file", arguments: "{}" } }] }, finish_reason: "tool_calls" }] }];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(`${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } })));
    const env = { CONFIG: { get: async () => null }, DEEPSEEK_API_KEY: "k", MODEL_VIA_GATEWAY: "false" } as unknown as import("../apps/api/src/env.ts").Env;
    const result = await (await ModelRouter.load(env)).chat("coder", { messages: [{ role: "user", content: "Hi" }], tools: [{ name: "repo_read_file", description: "", parameters: {} }] }, { preferred: { provider: "deepseek", model: "deepseek-v4-pro" }, onDelta: () => undefined });
    expect(result.message.raw).toEqual({ provider: "deepseek", content: { reasoning: "Erst lesen, dann ändern." } });
    expect(toWire(result.message, undefined, "deepseek").reasoning_content).toBe("Erst lesen, dann ändern.");
    expect(toWire(result.message, undefined, "gemini").reasoning_content).toBeUndefined();
    vi.unstubAllGlobals();
  });
});

describe("the error of a step without a model", () => {
  it("names every model it called and counts those it left out", async () => {
    const { summarizeAttempts } = await import("../apps/api/src/models/router.ts");
    const { isChatModel } = await import("../apps/api/src/models/discover.ts");
    const below = Array.from({ length: 300 }, (_, index) => `gemini/m${index}: unter der Mindestqualität der Rolle (0.45 < 0.77)`);
    const text = summarizeAttempts([...below, "openrouter/x: kostenpflichtig (Free-Modus)", "nvidia/kimi: nvidia: timeout, no answer within 45000 ms"]);
    expect(text).toBe("nvidia/kimi: nvidia: timeout, no answer within 45000 ms | 300 Modelle unter der Mindestqualität der Rolle (z. B. gemini/m0, gemini/m1, gemini/m2) | openrouter/x: kostenpflichtig (Free-Modus)");
    expect(isChatModel("gemini-3.1-flash-live-preview")).toBe(false);
    expect(isChatModel("gemini-4-live")).toBe(false);
    expect(isChatModel("gemini-flash-latest")).toBe(true);
    expect(isChatModel("meta/llama-3.3-70b-instruct")).toBe(true);
  });
});

describe("a model that fails after it began writing", () => {
  it("tells the listener that what streamed is void, and only when something streamed", async () => {
    const { ModelRouter } = await import("../apps/api/src/models/router.ts");
    const encoder = new TextEncoder();
    let reads = 0;
    const broken = () =>
      new Response(
        new ReadableStream({
          // The first piece arrives, the next read fails: the connection broke in the middle of the answer.
          pull(controller) {
            if (reads++ === 0) controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "Halb geschrie" } }] })}\n\n`));
            else controller.error(new Error("connection reset"));
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    vi.stubGlobal("fetch", vi.fn(async () => broken()));
    const env = { CONFIG: { get: async () => null }, DEEPSEEK_API_KEY: "k", MODEL_VIA_GATEWAY: "false" } as unknown as import("../apps/api/src/env.ts").Env;
    const router = await ModelRouter.load(env);
    const streamed: string[] = [];
    let restarts = 0;
    await expect(
      router.chat("coder", { messages: [{ role: "user", content: "Hi" }] }, { pinned: { provider: "deepseek", model: "deepseek-v4-pro" }, onDelta: (text) => void streamed.push(text), onRestart: () => void (restarts += 1) }),
    ).rejects.toThrow();
    expect(streamed.join("")).toContain("Halb geschrie");
    expect(restarts).toBeGreaterThanOrEqual(1);
    vi.unstubAllGlobals();
  });
});
