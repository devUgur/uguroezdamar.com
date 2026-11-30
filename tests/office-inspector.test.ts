import { describe, expect, it } from "vitest";
import { needsOwner } from "../apps/office/src/features/agents/ui/inspector/needsOwner.ts";
import { parseMainView, parseSelection, parseTab, selectionValue, type Selection } from "../apps/office/src/features/agents/ui/inspector/selection.ts";

/** The inspector's selection lives in the address: what is written must be read back, and nothing else counts. */
const parse = (query: string) => parseSelection(new URLSearchParams(query));

describe("selection in the address", () => {
  it("reads back everything it writes", () => {
    const all: Selection[] = [
      { kind: "usage" },
      { kind: "work" },
      { kind: "approvals" },
      { kind: "autonomy" },
      { kind: "initiatives" },
      { kind: "new-task" },
      { kind: "new-initiative" },
      { kind: "agent", id: "product-owner" },
      { kind: "task", id: "ad50e3f2-e171-47a0-9c46-947c38f70ef1" },
      { kind: "initiative", id: "93af9a99-968e-4363-9bef-f5b7a4741215" },
    ];
    for (const selection of all) expect(parse(`select=${encodeURIComponent(selectionValue(selection))}`)).toEqual(selection);
  });

  it("keeps old agent links and ignores anything it does not know", () => {
    expect(parse("agent=chef")).toEqual({ kind: "agent", id: "chef" });
    expect(parse("select=usage&agent=chef")).toEqual({ kind: "usage" });
    for (const query of ["", "select=", "select=agent", "select=agent:", "select=agent:../x", "select=secrets", "select=task:%3Cscript%3E"]) expect(parse(query)).toBeNull();
  });

  it("falls back to conversation and world", () => {
    expect(parseTab(new URLSearchParams("tab=settings"))).toBe("settings");
    expect(parseTab(new URLSearchParams("tab=nope"))).toBe("chat");
    expect(parseMainView(new URLSearchParams("view=board"))).toBe("board");
    expect(parseMainView(new URLSearchParams("view=3d"))).toBe("world");
  });
});

describe("what waits for Ugur", () => {
  const task = (id: string, projectId: string) => ({ id, projectId, title: `Ticket ${id}` }) as never;
  const delivery = (taskId: string, status: string) => ({ taskId, status }) as never;
  const board = {
    tasks: [task("t1", "a"), task("t2", "b"), task("t3", "a")],
    deliveries: [delivery("t1", "awaiting_acceptance"), delivery("t2", "waiting_owner"), delivery("t3", "running"), delivery("gone", "waiting_owner")],
    approvals: [
      { id: "p1", action: "repo_commit_files", summary: null, risk: "security", projectId: "a" },
      { id: "p2", action: "x", summary: "Firma", risk: null, projectId: null },
    ] as never,
    initiatives: [
      { id: "i1", projectId: "a", title: "Plan", planning: { status: "waiting_owner" }, questions: [{ answer: null }] },
      { id: "i2", projectId: "a", title: "fertig", planning: { status: "done" }, questions: [] },
    ] as never,
  };

  it("lists approvals first and leads to exactly the place", () => {
    expect(needsOwner(board, null).map((item) => item.key)).toEqual(["approval:p1", "approval:p2", "initiative:i1", "task:t1", "task:t2"]);
    expect(needsOwner(board, null)[2]).toMatchObject({ reason: "1 Rückfrage an dich", target: { kind: "initiative", id: "i1" } });
  });

  it("keeps to the scope", () => {
    expect(needsOwner(board, "b").map((item) => item.key)).toEqual(["approval:p2", "task:t2"]);
  });
});
