import { describe, expect, it } from "vitest";
import { INNER, layout, PER_PARENT } from "../apps/office/src/features/graph/layout.ts";
import type { Neighbor } from "../apps/office/src/features/graph/types.ts";
import { span, timeline, TIMELINE_BARS } from "../apps/office/src/features/usage/timeline.ts";
import type { RunTrace } from "../apps/office/src/features/usage/types.ts";
import { SECTIONS } from "../apps/office/src/lib/settingsMenu.ts";

/** Audit of 02.12.2026, step 5: the knowledge graph as a picture and in the menu, and a run as a timeline. */
const neighbor = (id: string, via?: string): Neighbor => ({ direction: "out", edge: "part_of", node: { id, type: "task", label: id }, ...(via ? { via } : {}) });

describe("the picture of a node's neighbourhood", () => {
  it("puts direct neighbours on the inner ring and the rest behind the neighbour they hang on", () => {
    const { placed, hidden } = layout([neighbor("a"), neighbor("b"), neighbor("a1", "a"), neighbor("a2", "a"), neighbor("b1", "b")], 600);
    expect(placed.filter((point) => point.level === 1).map((point) => point.neighbor.node.id)).toEqual(["a", "b"]);
    const [a, b] = placed;
    // The first one stands at the top, the centre is where its line starts.
    expect(Math.round(a!.x)).toBe(300);
    expect(a!.y).toBeLessThan(300);
    expect(a!.from).toEqual({ x: 300, y: 300 });
    // A node two steps away starts at its parent and lies further out than it.
    const a1 = placed.find((point) => point.neighbor.node.id === "a1")!;
    expect(a1.level).toBe(2);
    expect(Math.round(a1.from.y)).toBe(Math.round(a!.y));
    expect(Math.hypot(a1.x - 300, a1.y - 300)).toBeGreaterThan(Math.hypot(a!.x - 300, a!.y - 300));
    expect(b!.y).toBeGreaterThan(300);
    expect(hidden).toBe(0);
  });

  it("shows no node twice and says how many it left out", () => {
    const many = [...Array.from({ length: INNER + 3 }, (_, index) => neighbor(`n${index}`)), ...Array.from({ length: PER_PARENT + 2 }, (_, index) => neighbor(`c${index}`, "n0")), neighbor("n1", "n0")];
    const { placed, hidden } = layout(many, 600);
    const ids = placed.map((point) => point.neighbor.node.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(placed.filter((point) => point.level === 1)).toHaveLength(INNER);
    expect(placed.filter((point) => point.level === 2)).toHaveLength(PER_PARENT);
    // Three direct ones beyond the ring and two children beyond their parent's sector.
    expect(hidden).toBe(5);
    expect(layout([], 600)).toEqual({ placed: [], hidden: 0 });
  });

  it("is one click from the menu", () => {
    expect(SECTIONS.map((section) => section.path)).toEqual(expect.arrayContaining(["/settings/knowledge", "/settings/quality"]));
  });
});

describe("a run as a timeline", () => {
  const run = { id: "r", agentId: "developer", agent: "Developer", projectId: null, threadId: null, taskId: null, kind: "chat", status: "done", startedAt: 10_000, endedAt: 20_000, steps: 2, modelCalls: 2, toolCalls: 1, tokensIn: 0, tokensOut: 0, costUsd: 0, outcome: null } as RunTrace["run"];
  const model = (id: number, ts: number, latencyMs: number | null, status: "ok" | "error" = "ok") => ({ id, ts, latencyMs, status, model: "sonnet", step: id } as RunTrace["modelCalls"][number]);
  const tool = (id: number, ts: number, durationMs: number | null, ok = 1) => ({ id, ts, durationMs, ok, tool: "repo_read_file", step: id } as RunTrace["toolCalls"][number]);

  it("places every call from its start to its end, in the order they began", () => {
    const { bars, totalMs, hidden } = timeline({ run, modelCalls: [model(1, 13_000, 3_000), model(2, 19_000, 2_000, "error")], toolCalls: [tool(1, 14_500, 1_000, 0)] }, 0);
    expect(totalMs).toBe(10_000);
    expect(bars.map((bar) => [bar.kind, bar.startMs, bar.durationMs, bar.ok])).toEqual([["model", 0, 3_000, true], ["tool", 3_500, 1_000, false], ["model", 7_000, 2_000, false]]);
    expect(hidden).toBe(0);
  });

  it("stays a picture for a run that still runs, a call without a duration and a very long run", () => {
    const running = { ...run, status: "running", endedAt: null } as RunTrace["run"];
    expect(timeline({ run: running, modelCalls: [model(1, 12_000, null)], toolCalls: [] }, 40_000)).toMatchObject({ totalMs: 30_000, bars: [{ startMs: 2_000, durationMs: 0 }] });
    // A call that ended before the run's recorded start never gets a negative place.
    expect(timeline({ run, modelCalls: [model(1, 9_000, 500)], toolCalls: [] }, 0).bars[0]!.startMs).toBe(0);
    const long = timeline({ run, modelCalls: Array.from({ length: TIMELINE_BARS + 7 }, (_, index) => model(index, 11_000 + index, 1)), toolCalls: [] }, 0);
    expect([long.bars.length, long.hidden]).toEqual([TIMELINE_BARS, 7]);
    expect([span(950), span(75_000), span(120_000)]).toEqual(["1 s", "1 min 15 s", "2 min"]);
  });
});
