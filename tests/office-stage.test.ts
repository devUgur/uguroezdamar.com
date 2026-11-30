import { describe, expect, it } from "vitest";
import { activeChoices, filterTasks, NO_FILTER, NOBODY, toggled } from "../apps/office/src/features/agents/ui/board/filter.ts";
import { currentTickets } from "../apps/office/src/features/agents/ui/board/tickets.ts";
import { DEFAULT_PREFS, parsePrefs } from "../apps/office/src/features/agents/ui/hud/stagePrefs.ts";

const task = (id: string, change: object = {}) => ({ id, title: `Ticket ${id}`, description: null, status: "ready", priority: "normal", agent: null, ...change }) as never;
const ids = (tasks: { id: string }[]) => tasks.map((entry) => entry.id);

describe("filter of the board", () => {
  const tasks = [
    task("a", { title: "README schreiben", priority: "high", agent: { id: "developer", name: "Entwickler" } }),
    task("b", { title: "Prüfskript", description: "prüft die README", status: "blocked" }),
    task("c", { title: "Startseite", status: "done", agent: { id: "reviewer", name: "QA-Reviewer" } }),
  ];

  it("leaves everything without a choice", () => {
    expect(ids(filterTasks(tasks, NO_FILTER))).toEqual(["a", "b", "c"]);
    expect(activeChoices({ ...NO_FILTER, text: "x" })).toBe(0);
  });

  it("finds every word in title, description or name, in any case", () => {
    expect(ids(filterTasks(tasks, { ...NO_FILTER, text: "readme" }))).toEqual(["a", "b"]);
    expect(ids(filterTasks(tasks, { ...NO_FILTER, text: " README  entwickler " }))).toEqual(["a"]);
    expect(filterTasks(tasks, { ...NO_FILTER, text: "readme reviewer" })).toEqual([]);
  });

  it("joins choices of one kind and narrows by the next", () => {
    expect(ids(filterTasks(tasks, { ...NO_FILTER, agents: ["developer", NOBODY] }))).toEqual(["a", "b"]);
    expect(ids(filterTasks(tasks, { ...NO_FILTER, agents: ["developer", NOBODY], statuses: ["blocked"] }))).toEqual(["b"]);
    expect(ids(filterTasks(tasks, { ...NO_FILTER, priorities: ["high"] }))).toEqual(["a"]);
    expect(toggled(toggled([] as string[], "x"), "x")).toEqual([]);
  });
});

describe("what each agent works on", () => {
  it("prefers the running step to an assigned ticket", () => {
    const board = {
      tasks: [task("a", { status: "in_progress", agent: { id: "developer" } }), task("b", { status: "qa", agent: { id: "reviewer" } }), task("c"), task("d", { status: "done", agent: { id: "chef" } })],
      deliveries: [{ taskId: "c", status: "running", steps: [{ status: "running", agentId: "developer" }] }] as never,
    };
    expect(currentTickets(board)).toEqual({ developer: "Ticket c", reviewer: "Ticket b" });
  });
});

describe("how somebody likes to see the office", () => {
  it("takes what is valid and falls back field by field", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("not json")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("null")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs(JSON.stringify({ mode: "2d", labels: "loud", quality: "low", inspectorOpen: false, inspectorWidth: 20 }))).toEqual({ ...DEFAULT_PREFS, mode: "2d", quality: "low", inspectorOpen: false });
    expect(parsePrefs(JSON.stringify({ inspectorWidth: 512.6 })).inspectorWidth).toBe(513);
  });
});
