import { describe, expect, it } from "vitest";
import { mergeEvents, runsOf, sumTotals } from "../apps/office/src/features/agents/ui/stream/runs.ts";

const event = (id: number, type: string, threadId: string, data: object = {}, more: object = {}) => ({ id, ts: id * 1_000, type, agentId: "developer", threadId, data: data as Record<string, unknown>, ...more });

describe("the history of agents (ADR 0051)", () => {
  it("keeps each event once and in order", () => {
    const merged = mergeEvents([event(2, "thinking", "a"), event(4, "message", "a")], [event(1, "user_message", "a"), event(4, "message", "a")]);
    expect(merged.map(({ id }) => id)).toEqual([1, 2, 4]);
    expect(mergeEvents(merged, [event(5, "message", "a")], 2).map(({ id }) => id)).toEqual([4, 5]);
  });

  it("reads two runs that happened at the same time as two runs, the newest first", () => {
    const events = [
      event(1, "user_message", "a", { text: "Mach A" }, { taskId: "t" }),
      event(2, "user_message", "b", { text: "Was machst du?" }),
      event(3, "tool_call", "a", { tool: "read", callId: "1", args: "{}" }),
      event(4, "tool_call", "b", { tool: "read", callId: "1", args: "{}" }),
      event(5, "tool_result", "a", { tool: "read", callId: "1", ok: false, preview: "kaputt" }),
      event(6, "model_result", "b", { step: 1 }, { tokensIn: 100, tokensOut: 20, costUsd: 0.5 }),
      event(7, "message", "b", { text: "Ich warte." }),
      { ...event(8, "node_online", "", {}), agentId: undefined, threadId: undefined },
    ];
    const runs = runsOf(events, [{ id: "t", title: "Ticket A" }], 10_000);
    expect(runs.map((run) => [run.title, run.activity])).toEqual([["Gespräch", "idle"], ["Ticket A", "working"]]);
    expect(runs[1]?.entries.find((entry) => entry.kind === "tool")).toMatchObject({ state: "failed" });
    expect(runs[0]?.entries.find((entry) => entry.kind === "tool")).toMatchObject({ state: "running" });
    expect(sumTotals(runs)).toMatchObject({ tokensIn: 100, tokensOut: 20, costUsd: 0.5, tools: 2 });
  });
});
