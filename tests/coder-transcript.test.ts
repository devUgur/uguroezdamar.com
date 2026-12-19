import { afterEach, describe, expect, it, vi } from "vitest";
import { localImplementationTranscript } from "../apps/api/src/nodes/implement.ts";
import { coderItems } from "../apps/api/src/nodes/port.ts";
import { transcriptRelay } from "../tooling/cli/src/commands/coder-relay.ts";
import { CoderStream } from "../tooling/cli/src/commands/coder-stream.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * ADR 0049: the coder on a node streams its work. The node reads Claude Code's stream-json, the platform stores each
 * item as a `coder_step` event of the step's conversation, and the Office shows it like a cloud run.
 */
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const lines = (...objects: unknown[]) => objects.map((object) => JSON.stringify(object)).join("\n") + "\n";

describe("reading Claude Code's stream", () => {
  it("numbers the turns, pairs calls with results and reports each turn's tokens once", () => {
    const stream = new CoderStream();
    const usage = { input_tokens: 10, cache_read_input_tokens: 90, cache_creation_input_tokens: 0, output_tokens: 40 };
    const out = stream.push(
      lines(
        { type: "system", subtype: "init", model: "claude-x" },
        { type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Ich lese" } } },
        { type: "assistant", message: { id: "m1", model: "claude-x", content: [{ type: "text", text: "Ich lese die README." }], usage } },
        { type: "assistant", message: { id: "m1", model: "claude-x", content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "README.md" } }], usage } },
        { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "# Projekt" }] }] } },
        { type: "assistant", message: { id: "m2", model: "claude-x", content: [{ type: "text", text: "Fertig." }], usage: { input_tokens: 5, output_tokens: 3 } } },
      ) + '{"type":"result","subtype":"success","is_error":false,"result":"Fertig.\\nÜbergabe:","num_turns":2,"duration_ms":1200,"total_cost_usd":0.02,"usage":{"input_tokens":15,"output_tokens":43}}',
    );
    const ended = stream.end();
    const items = [...out, ...ended].flatMap((line) => line.items);
    expect(out[0]?.delta).toBe("Ich lese");
    expect(items.map((item) => item.kind)).toEqual(["text", "tool_call", "tool_result", "usage", "text", "usage", "result"]);
    expect(items[1]).toMatchObject({ kind: "tool_call", step: 1, callId: "t1", tool: "Read" });
    expect(items[2]).toMatchObject({ kind: "tool_result", callId: "t1", ok: true, preview: "# Projekt" });
    expect(items[3]).toMatchObject({ kind: "usage", step: 1, tokensIn: 100, tokensOut: 40, cacheReadTokens: 90 });
    expect(items[5]).toMatchObject({ kind: "usage", step: 2, tokensIn: 5, tokensOut: 3 });
    expect(items[6]).toMatchObject({ kind: "result", ok: true, turns: 2, tokensIn: 15, tokensOut: 43, notionalUsd: 0.02 });
    expect(ended.find((line) => line.result)?.result).toEqual({ text: "Fertig.\nÜbergabe:", ok: true });
  });

  it("redacts secrets and cuts long previews before they leave the machine", () => {
    const stream = new CoderStream();
    const [line] = stream.push(lines({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t", is_error: true, content: `ghp_${"a".repeat(36)} ${"x".repeat(2_000)}` }] } }));
    const item = line?.items[0];
    expect(item).toMatchObject({ kind: "tool_result", ok: false });
    expect(item && "preview" in item ? item.preview : "").not.toContain("ghp_aaaa");
    expect(item && "preview" in item ? item.preview.length : 0).toBeLessThanOrEqual(601);
  });

  it("bundles items and deltas into few socket messages", () => {
    vi.useFakeTimers();
    const sent: { type: string; items?: unknown[]; text?: string }[] = [];
    const relay = transcriptRelay("job", (text) => sent.push(JSON.parse(text) as (typeof sent)[number]));
    relay.delta("a");
    relay.delta("b");
    relay.items([{ kind: "text", step: 1, text: "x" }]);
    relay.items([{ kind: "text", step: 1, text: "y" }]);
    expect(sent).toHaveLength(0);
    vi.advanceTimersByTime(1_000);
    expect(sent.map((message) => message.type)).toEqual(["job_delta", "job_transcript"]);
    expect(sent[0]?.text).toBe("ab");
    expect(sent[1]?.items).toHaveLength(2);
  });
});

describe("the platform's side", () => {
  it("keeps only valid items within the limits", () => {
    const items = coderItems([
      { kind: "text", step: 1, text: "ok" },
      { kind: "tool_call", step: 1, tool: "rm -rf /", args: "" },
      { kind: "usage", step: 1, tokensIn: -5, tokensOut: 7 },
      { kind: "shell", step: 1 },
      "nonsense",
    ]);
    expect(items).toEqual([
      { kind: "text", step: 1, text: "ok" },
      { kind: "usage", step: 1, model: undefined, tokensIn: 0, tokensOut: 7, cacheReadTokens: 0 },
    ]);
  });

  it("stores the transcript of the node's open job in the step's conversation, with tokens on usage items only", async () => {
    const h = apiHarness({});
    const node = "d6fd9abe-5902-40bc-a333-d2176ffbb709";
    const jobId = "0b4c9d43-5a4e-4b8e-9a43-3c6c2b9f1e11";
    await h.env.CONFIG.put(`node-impl-open:${node}`, jobId);
    await h.env.CONFIG.put(`node-impl:${jobId}`, JSON.stringify({ tenantId: "owner", nodeId: node, projectId: "p", taskId: "t", threadId: "th", runId: "r", repo: "a/b", branch: "agent/x", title: "x" }));

    expect(await localImplementationTranscript(h.env, "owner", "other", { id: jobId, items: [{ kind: "text", step: 1, text: "x" }] })).toBe(false);
    expect(await localImplementationTranscript(h.env, "owner", node, { id: jobId, items: [
      { kind: "tool_call", step: 1, callId: "c", tool: "Edit", args: "{}" },
      { kind: "usage", step: 1, tokensIn: 1200, tokensOut: 80, cacheReadTokens: 1000 },
      { kind: "result", step: 1, ok: true, turns: 1, durationMs: 1, tokensIn: 1200, tokensOut: 80, notionalUsd: 0.1 },
    ] })).toBe(true);
    const { results } = await h.db.prepare("SELECT agent_id, thread_id, type, data, tokens_in, tokens_out, cost_usd FROM events WHERE type = 'coder_step' ORDER BY id").all<{ agent_id: string; thread_id: string; data: string; tokens_in: number; tokens_out: number; cost_usd: number }>();
    expect(results).toHaveLength(3);
    expect(results.every((row) => row.agent_id === "developer" && row.thread_id === "th" && row.cost_usd === 0)).toBe(true);
    expect(results.map((row) => [row.tokens_in, row.tokens_out])).toEqual([[0, 0], [1200, 80], [0, 0]]);
    expect(JSON.parse(results[0]!.data)).toMatchObject({ kind: "tool_call", tool: "Edit", jobId, nodeId: node });

    // The result of that call arrives in a later message: the CLI's tool stands in the tool log, with its outcome (E9).
    await localImplementationTranscript(h.env, "owner", node, { id: jobId, items: [
      { kind: "tool_result", step: 1, callId: "c", ok: false, preview: "String to replace not found" },
      { kind: "tool_result", step: 2, callId: "nie-gesehen", ok: true, preview: "ok" },
    ] });
    const calls = (await h.db.prepare("SELECT run_id, agent_id, tool, args_preview, ok, result_preview FROM tool_calls ORDER BY id").all<Record<string, unknown>>()).results;
    expect(calls).toEqual([
      { run_id: "r", agent_id: "developer", tool: "cli:Edit", args_preview: "{}", ok: 0, result_preview: "String to replace not found" },
      { run_id: "r", agent_id: "developer", tool: "cli:unbekannt", args_preview: null, ok: 1, result_preview: "ok" },
    ]);
  });
});
