import { describe, expect, it } from "vitest";
import { duration, progressLine, runningStep } from "../apps/office/src/features/agents/ui/board/progress.ts";
import { byProject, needsOwner, sourcesLine, waitingSince } from "../apps/office/src/features/agents/ui/inspector/needsOwner.ts";
import { DEFAULT_AGENT_TAB, parseMainView, parseSelection, parseTab, parseThread, selectionValue, tabFor, type Selection } from "../apps/office/src/features/agents/ui/inspector/selection.ts";
import { chatHref, closeSettings, onCloseSettings } from "../apps/office/src/lib/place.ts";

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
      { kind: "send-work" },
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

  it("falls back to the profile and the world", () => {
    expect(parseTab(new URLSearchParams("tab=settings"))).toBe("settings");
    expect(parseTab(new URLSearchParams("tab=skills"))).toBe("skills");
    expect(parseTab(new URLSearchParams("tab=nope"))).toBe("profile");
    expect(parseTab(new URLSearchParams(""))).toBe(DEFAULT_AGENT_TAB);
    expect(parseMainView(new URLSearchParams("view=board"))).toBe("board");
    expect(parseMainView(new URLSearchParams("view=3d"))).toBe("world");
  });

  it("keeps the tab from one person to the next, and opens the first on the profile (03.12.2026)", () => {
    const agent = (id: string): Selection => ({ kind: "agent", id });
    // Nothing chosen yet: who the agent is.
    expect(tabFor(agent("chef"), undefined, DEFAULT_AGENT_TAB)).toBe("profile");
    // On "Verlauf" with one agent, the next one opens on "Verlauf" too, a developer at a seat as well.
    expect(tabFor(agent("qa"), undefined, "log")).toBe("log");
    expect(tabFor({ kind: "seat", id: "cloud" }, undefined, "log")).toBe("log");
    // What a menu or a desk asks for wins.
    expect(tabFor(agent("qa"), "chat", "log")).toBe("chat");
    // A task or an area has no tabs; the address carries none for it.
    expect(tabFor({ kind: "task", id: "t1" }, undefined, "log")).toBeNull();
    expect(tabFor(null, undefined, "log")).toBeNull();
  });

  it("opens a conversation as a menu of the office, in its project", () => {
    const query = new URLSearchParams(chatHref("8eeed49a-b551-46af-8bed-89cd01907560", "web").slice(2));
    expect(parseMainView(query)).toBe("chats");
    expect(parseThread(query)).toBe("8eeed49a-b551-46af-8bed-89cd01907560");
    expect(query.get("project")).toBe("web");
    expect(parseThread(new URLSearchParams("thread=../x"))).toBeNull();
  });

  it("closes the settings for whoever asks, and only while they are open", () => {
    let closed = 0;
    const stop = onCloseSettings(() => (closed += 1));
    closeSettings();
    stop();
    closeSettings();
    expect(closed).toBe(1);
  });
});

describe("what waits for Ugur", () => {
  const task = (id: string, projectId: string) => ({ id, key: null, projectId, title: `Ticket ${id}`, updatedAt: 60, agent: null }) as never;
  const delivery = (taskId: string, status: string) => ({ taskId, status, note: null, steps: [] }) as never;
  const board = {
    tasks: [task("t1", "a"), task("t2", "b"), task("t3", "a")],
    deliveries: [delivery("t1", "awaiting_acceptance"), delivery("t2", "waiting_owner"), delivery("t3", "running"), delivery("gone", "waiting_owner")],
    approvals: [
      { id: "p1", agentId: "developer", action: "repo_commit_files", summary: null, risk: "security", warnings: ["CI-Workflow"], projectId: "a", createdAt: 120 },
      { id: "p2", agentId: "chef", action: "x", summary: "Firma", risk: null, warnings: [], projectId: null },
    ] as never,
    initiatives: [
      { id: "i1", projectId: "a", title: "Plan", planning: { status: "waiting_owner", steps: [] }, questions: [{ question: "Auch bei Pull Requests?", answer: null, askedBy: "product-owner" }], createdAt: 60 },
      { id: "i2", projectId: "a", title: "fertig", planning: { status: "done" }, questions: [] },
    ] as never,
  };

  it("lists approvals first and leads to exactly the place", () => {
    expect(needsOwner(board, null).map((item) => item.key)).toEqual(["approval:p1", "approval:p2", "initiative:i1", "task:t1", "task:t2"]);
    expect(needsOwner(board, null)[2]).toMatchObject({ reason: "1 Rückfrage an dich", target: { kind: "initiative", id: "i1" } });
  });

  it("says where each item comes from: project, agent and ticket key", () => {
    const items = needsOwner(board, null);
    expect(items.map((item) => item.source)).toEqual(["approval", "approval", "initiative", "ticket", "ticket"]);
    expect(items[0]).toMatchObject({ projectId: "a", agentId: "developer", detail: "CI-Workflow", at: 120_000 });
    expect(items[2]).toMatchObject({ projectId: "a", agentId: "product-owner", detail: "Auch bei Pull Requests?" });
    // Grouped by project in the order they ring, the company level last.
    expect(byProject(items).map((group) => [group.projectId, group.items.length])).toEqual([["a", 3], ["b", 1], [null, 1]]);
    expect(sourcesLine(items)).toBe("2 Freigaben · 1 Vorhaben · 2 Tickets");
  });

  it("names how long something waits", () => {
    expect([waitingSince(null, 0), waitingSince(0, null), waitingSince(0, 30_000), waitingSince(0, 5 * 60_000), waitingSince(0, 3 * 3_600_000), waitingSince(0, 26 * 3_600_000), waitingSince(0, 72 * 3_600_000)]).toEqual([null, null, "gerade eben", "seit 5 Min.", "seit 3 Std.", "seit 1 Tag", "seit 3 Tagen"]);
  });

  it("keeps to the scope", () => {
    expect(needsOwner(board, "b").map((item) => item.key)).toEqual(["approval:p2", "task:t2"]);
  });

  it("rings for an answer of handed-on work and leads into the conversation it came from (orchestration plan O2)", () => {
    const answers = [{ id: "d1", fromThread: "th-1", toAgent: "tech-lead", brief: "Volltextsuche prüfen", projectId: "a", at: 0 }];
    expect(needsOwner({ ...board, answers }, null).at(-1)).toMatchObject({ key: "answer:d1", source: "answer", title: "Volltextsuche prüfen", reason: "Antwort im Gespräch", projectId: "a", agentId: "tech-lead", target: { kind: "thread", id: "th-1" } });
    expect(needsOwner({ ...board, answers }, "b").some((item) => item.key === "answer:d1")).toBe(false);
  });
});

describe("what runs right now", () => {
  const step = (status: string, progress: object | null = null) => ({ step: "implement", label: "Umsetzung", agentId: "developer", threadId: "t", attempt: 1, status, summary: null, startedAt: 60_000, progress }) as never;
  const delivery = (status: string, steps: never[]) => ({ id: "r", taskId: "t", status, step: "implement", rework: 0, note: null, steps }) as never;

  it("is the last running step of a workflow that runs, and nothing while it waits or is over", () => {
    expect(runningStep(delivery("running", [step("failed"), step("running")]))).toMatchObject({ status: "running" });
    for (const status of ["waiting_owner", "awaiting_acceptance", "done", "cancelled"]) expect(runningStep(delivery(status, [step("running")]))).toBeNull();
    expect(runningStep(delivery("running", [step("waiting_approval")]))).toBeNull();
    expect(runningStep(null)).toBeNull();
  });

  it("names the machine and its phase, or the step in the cloud, with the time since it began", () => {
    const coding = step("running", { machine: "Desktop", phase: "coding", since: 300_000, startedAt: 120_000 });
    expect(progressLine(coding, 420_000)).toBe("programmiert auf Desktop · seit 5 Min.");
    expect(progressLine(coding, null)).toBe("programmiert auf Desktop");
    expect(progressLine(step("running"), 120_000)).toBe("Umsetzung · seit 1 Min.");
    expect([duration(-5), duration(59_000), duration(61 * 60_000)]).toEqual(["unter 1 Min.", "unter 1 Min.", "1 Std. 1 Min."]);
  });
});
