import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyError } from "../apps/api/src/models/health.ts";
import { ModelError } from "../apps/api/src/models/port.ts";
import { toWire } from "../apps/api/src/models/openai-compatible.ts";
import { argumentsObject, wireArguments } from "../apps/api/src/models/tool-arguments.ts";
import { HEARTBEAT_MS, STALL_MS } from "../apps/api/src/runtime/limits.ts";
import { wakeQuietRuns } from "../apps/api/src/runtime/quiet-runs.ts";
import { CUT_OFF, openToolCalls, ThreadRuntime } from "../apps/api/src/runtime/thread-runtime.ts";
import { actorThread } from "../apps/api/src/runtime/thread-store.ts";
import type { Env } from "../apps/api/src/env.ts";
import { apiHarness } from "./_helpers/api-env.ts";
import { memoryActorState } from "./_helpers/memory-actor.ts";

afterEach(() => vi.unstubAllGlobals());

/**
 * 07.12.2026 on dev: Gemini's stream gave two parallel tool calls the same index; they were stored as one call
 * ("repo_search_codecode_verify", `{…}{…}`), and from then on every provider refused every request of the developer's
 * conversation. The DevOps agent's stage was cut off by a deploy and stood at "denkt" for an hour without a word.
 */
describe("a conversation a broken tool call can no longer poison", () => {
  it("keeps parallel calls of one stream apart when the provider gives them one index but their own ids", async () => {
    const { ModelRouter } = await import("../apps/api/src/models/router.ts");
    const chunks = [
      { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_a", function: { name: "repo_search_code", arguments: '{"query":"filename:PRODUCT.md"}' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_b", function: { name: "code_verify", arguments: '{"ref":"agent/x","command":"check"}' } }] }, finish_reason: "tool_calls" }] },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(`${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } })));
    const env = { CONFIG: { get: async () => null }, DEEPSEEK_API_KEY: "k", MODEL_VIA_GATEWAY: "false" } as unknown as Env;
    const tools = [{ name: "repo_search_code", description: "", parameters: {} }, { name: "code_verify", description: "", parameters: {} }];
    const result = await (await ModelRouter.load(env)).chat("coder", { messages: [{ role: "user", content: "x" }], tools }, { preferred: { provider: "deepseek", model: "deepseek-v4-pro" }, onDelta: () => undefined });
    expect(result.message.toolCalls).toEqual([
      { id: "call_a", name: "repo_search_code", arguments: '{"query":"filename:PRODUCT.md"}' },
      { id: "call_b", name: "code_verify", arguments: '{"ref":"agent/x","command":"check"}' },
    ]);
  });

  it("still joins the pieces of one call's arguments", async () => {
    const { ModelRouter } = await import("../apps/api/src/models/router.ts");
    const chunks = [
      { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_a", function: { name: "repo_read_file", arguments: '{"path":' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"a.md"}' } }] }, finish_reason: "tool_calls" }] },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(`${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } })));
    const env = { CONFIG: { get: async () => null }, DEEPSEEK_API_KEY: "k", MODEL_VIA_GATEWAY: "false" } as unknown as Env;
    const result = await (await ModelRouter.load(env)).chat("coder", { messages: [{ role: "user", content: "x" }], tools: [{ name: "repo_read_file", description: "", parameters: {} }] }, { preferred: { provider: "deepseek", model: "deepseek-v4-pro" }, onDelta: () => undefined });
    expect(result.message.toolCalls).toEqual([{ id: "call_a", name: "repo_read_file", arguments: '{"path":"a.md"}' }]);
  });

  it("sends a stored call with broken arguments as one valid object, without changing what was stored", () => {
    const merged = '{"query":"filename:PRODUCT.md"}{"ref":"agent/VS-9","command":"check"}';
    expect(wireArguments(merged)).toBe('{"query":"filename:PRODUCT.md"}');
    expect(wireArguments('{"text":"a } b"} trailing')).toBe('{"text":"a } b"}');
    expect(wireArguments("nicht json")).toBe("{}");
    expect(wireArguments("")).toBe("{}");
    expect(wireArguments("[1,2]")).toBe("{}");
    expect(wireArguments('{"ok":true}')).toBe('{"ok":true}');
    expect(argumentsObject(merged)).toEqual({ query: "filename:PRODUCT.md" });
    const message = { role: "assistant" as const, content: null, toolCalls: [{ id: "c1", name: "repo_search_codecode_verify", arguments: merged }] };
    const wire = toWire(message) as { tool_calls: { function: { arguments: string } }[] };
    expect(JSON.parse(wire.tool_calls[0]?.function.arguments ?? "")).toEqual({ query: "filename:PRODUCT.md" });
    expect(message.toolCalls[0]?.arguments).toBe(merged);
  });

  it("blames the request, not the model's tools, when a provider refuses a message of the conversation", () => {
    const mistral = new ModelError('nvidia 400: {"message":"Validation: `messages[24].tool_calls[0].function.arguments` must be a valid JSON object string"}', "nvidia", 400);
    expect(classifyError(mistral).kind).toBe("rejected");
    expect(classifyError(new ModelError('gemini 400: [{"error":{"message":"Request contains an invalid argument."}}]', "gemini", 400)).kind).toBe("rejected");
    expect(classifyError(new ModelError("groq 400: tools are not supported", "groq", 400)).kind).toBe("no_tools");
  });
});

const RUN_INPUT = { tenantId: "owner", threadId: "t-cut", agentId: "chef", projectId: "uguroezdamar" };

/** A thread whose stage was cut off `quietMs` ago, in the middle of a tool call that never got its result. */
async function cutOffThread(quietMs: number, resumes = 0, agentId = "chef") {
  const harness = apiHarness();
  const actor = memoryActorState();
  const host = actorThread(actor.state);
  const runtime = new ThreadRuntime(host, harness.env);
  const now = Date.now();
  await host.store.messages.append({ role: "user", content: "Lies die Datei" });
  await host.store.messages.append({ role: "assistant", content: null, toolCalls: [{ id: "c1", name: "repo_read_file", arguments: '{"path":"a"}' }, { id: "c2", name: "repo_read_file", arguments: '{"path":"b"}' }] });
  await host.store.messages.append({ role: "tool", toolCallId: "c1", content: "{}" });
  await host.store.put("run", { ...RUN_INPUT, agentId, runId: "run-cut", steps: 3, stages: 1, startedAt: now - 3_600_000, touchedAt: now - quietMs, inStage: now - quietMs - 1000, historyFrom: 1, placed: true, resumes });
  const events = async () => (await harness.db.prepare("SELECT type, data FROM events WHERE thread_id = 't-cut' ORDER BY id").all<{ type: string; data: string }>()).results;
  return { ...harness, ...actor, host, runtime, events };
}

describe("a stage cut off by a restart", () => {
  it("names the tool calls of the last turn that have no result", () => {
    const call = (id: string) => ({ id, name: "t", arguments: "{}" });
    expect(openToolCalls([{ role: "assistant", content: null, toolCalls: [call("a"), call("b")] }, { role: "tool", toolCallId: "a", content: "{}" }])).toEqual(["b"]);
    expect(openToolCalls([{ role: "assistant", content: null, toolCalls: [call("a")] }, { role: "tool", toolCallId: "a", content: "{}" }, { role: "assistant", content: "fertig" }])).toEqual([]);
    expect(openToolCalls([{ role: "user", content: "hi" }])).toEqual([]);
  });

  it("is left alone while it still says it is alive", async () => {
    const { runtime, clock, events, values } = await cutOffThread(30_000);
    await runtime.alarm();
    expect(await events()).toEqual([]);
    expect(values.get("run")).toBeDefined();
    // Another instance ran it: it looks again once two heartbeats were missed, not after STALL_MS.
    expect(clock.alarm).toBeGreaterThan(Date.now() + 2 * HEARTBEAT_MS - 30_000 - 1000);
    expect(clock.alarm).toBeLessThan(Date.now() + STALL_MS);
  });

  it("is taken up after two missed heartbeats when the instance that ran it is gone (a deploy)", async () => {
    const { runtime, events } = await cutOffThread(2 * HEARTBEAT_MS + 10_000, 0, "nobody");
    await runtime.alarm();
    expect((await events()).map((event) => event.type)[0]).toBe("run_resumed");
  });

  it("closes the open tool call with a note and goes on where it stopped", async () => {
    // An unknown agent ends the stage at once, after the resumption: enough to see what the resumption did.
    const { runtime, host, events } = await cutOffThread(STALL_MS + 60_000, 0, "nobody");
    await runtime.alarm();
    const types = (await events()).map((event) => event.type);
    expect(types[0]).toBe("run_resumed");
    const messages = await host.store.messages.recent(10);
    const closing = messages.find((message) => message.role === "tool" && message.toolCallId === "c2");
    expect(JSON.parse(closing?.content ?? "{}")).toEqual({ error: CUT_OFF });
    // c1 had its result and keeps only that one.
    expect(messages.filter((message) => message.toolCallId === "c1")).toHaveLength(1);
  });

  it("ends with the reason after being cut off too often, so the workflow and the office hear of it", async () => {
    const { runtime, events, values } = await cutOffThread(STALL_MS + 60_000, 3);
    await runtime.alarm();
    const stored = await events();
    expect(stored.map((event) => event.type)).toContain("error");
    expect(stored.find((event) => event.type === "error")?.data).toContain("unterbrochen");
    expect(values.get("run")).toBeUndefined();
  });

  it("wakes a quiet run when somebody asks for its status, instead of dropping it without a word", async () => {
    const { runtime, clock, values, events } = await cutOffThread(3 * STALL_MS);
    clock.alarm = null;
    expect(await runtime.status()).toMatchObject({ running: true });
    expect(clock.alarm).not.toBeNull();
    expect(clock.alarm).toBeLessThanOrEqual(Date.now());
    expect(values.get("run")).toBeDefined();
    expect(await events()).toEqual([]);
  });
});

describe("the maintenance and quiet runs", () => {
  it("asks every cloud run that went quiet for its status, and leaves busy and machine runs alone", async () => {
    const { env, db } = apiHarness();
    const now = Date.now();
    const put = (key: string, value: unknown) => db.prepare("INSERT INTO thread_values (thread_key, key, tenant_id, value) VALUES (?, 'run', 'owner', ?)").bind(key, JSON.stringify(value)).run();
    await put("thread:quiet", { touchedAt: now - 3 * STALL_MS });
    await put("thread:busy", { touchedAt: now - 30_000 });
    await put("thread:machine", { touchedAt: now - 3 * STALL_MS, machine: { jobId: "j", nodeId: "n", deadline: now + 60_000 } });
    const asked: string[] = [];
    const agents = { get: (name: string) => ({ status: async () => void asked.push(name) }) };
    expect(await wakeQuietRuns({ ...env, AGENTS: agents } as unknown as Env, now)).toBe(1);
    expect(asked).toEqual(["thread:quiet"]);
  });
});

describe("what the office shows of it", () => {
  it("names the models that did not answer, then the one that took the step, and notes a resumption", async () => {
    const { NO_RUN, reduceRun } = await import("../apps/office/src/features/agents/ui/chat/useLiveRun.ts");
    const { ACTIVITY_BY_EVENT } = await import("../apps/office/src/features/agents/ui/office/agentState.ts");
    let run = reduceRun(NO_RUN, { id: 1, type: "thinking", data: { step: 6 } });
    run = reduceRun(run, { id: 2, type: "model_attempt", data: { step: 6, model: "nvidia/moonshotai/kimi-k3.1-pro", kind: "outage", text: "überlastet" } });
    expect(run.status).toBe("sucht ein freies Modell · kimi-k3.1-pro überlastet, nächstes …");
    expect(run.running).toBe(true);
    run = reduceRun(run, { id: 3, type: "model_result", data: { step: 6, model: "gemini/gemini-3.6-flash" } });
    expect(run.status).toBe("Schritt 6 · gemini-3.6-flash");
    run = reduceRun(run, { id: 4, type: "run_resumed", data: { step: 7 } });
    expect(run.activity.at(-1)).toMatchObject({ state: "note", label: "Nach einem Neustart der Plattform weitergemacht (Schritt 7)" });
    expect(ACTIVITY_BY_EVENT.model_attempt).toBe("working");
    expect(ACTIVITY_BY_EVENT.run_resumed).toBe("working");
  });
});
