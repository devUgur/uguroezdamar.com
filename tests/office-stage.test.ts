import { describe, expect, it } from "vitest";
import { activeChoices, filterTasks, NO_FILTER, NOBODY, quickCounts, toggled } from "../apps/office/src/features/agents/ui/board/filter.ts";
import { faceSide, shortestTurn } from "../apps/office/src/features/agents/ui/world/framing.ts";
import { currentTickets } from "../apps/office/src/features/agents/ui/board/tickets.ts";
import { DEFAULT_PREFS, parsePrefs } from "../apps/office/src/features/agents/ui/hud/stagePrefs.ts";
import { wearsName } from "../apps/office/src/features/agents/ui/world/labels.ts";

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

  it("offers what most often matters as one choice, with how many there are", () => {
    const deliveries = [{ taskId: "a", status: "running" }, { taskId: "c", status: "awaiting_acceptance" }] as never;
    expect(quickCounts(tasks, NO_FILTER, deliveries)).toEqual({ all: 3, owner: 1, running: 1, blocked: 1 });
    expect(ids(filterTasks(tasks, { ...NO_FILTER, quick: "owner" }, deliveries))).toEqual(["c"]);
  });

  it("orders by priority, by time or by title", () => {
    const some = [task("x", { title: "Z", updatedAt: 3 }), task("y", { title: "A", updatedAt: 1, priority: "urgent" }), task("z", { title: "M", updatedAt: 2, priority: "low" })];
    expect(ids(filterTasks(some, NO_FILTER))).toEqual(["y", "x", "z"]);
    expect(ids(filterTasks(some, { ...NO_FILTER, sort: "updated" }))).toEqual(["x", "z", "y"]);
    expect(ids(filterTasks(some, { ...NO_FILTER, sort: "title" }))).toEqual(["y", "z", "x"]);
  });
});

describe("what each agent works on", () => {
  it("prefers the running step to an assigned ticket", () => {
    const board = {
      tasks: [task("a", { status: "in_progress", agent: { id: "developer" } }), task("b", { status: "qa", agent: { id: "reviewer" } }), task("c"), task("d", { status: "done", agent: { id: "chef" } })],
      deliveries: [{ taskId: "c", status: "running", steps: [{ status: "running", agentId: "developer" }] }] as never,
    };
    expect(currentTickets(board)).toEqual({ developer: { id: "c", title: "Ticket c" }, reviewer: { id: "b", title: "Ticket b" } });
  });
});

describe("the way of the camera", () => {
  it("turns the shorter way round", () => {
    expect(shortestTurn(0, Math.PI * 1.5)).toBeCloseTo(-Math.PI / 2);
    expect(shortestTurn(7, 7 + Math.PI * 4)).toBeCloseTo(7);
    expect(shortestTurn(-3, 3)).toBeCloseTo(3 - Math.PI * 2);
  });

  it("looks at a face from the side it is already on", () => {
    expect(faceSide(0, 1)).toBeGreaterThan(0);
    expect(faceSide(0, -1)).toBeLessThan(0);
    expect(faceSide(Math.PI, -3)).toBeGreaterThan(0);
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

  it("starts with name tags only for the selection and a camera that follows", () => {
    expect(DEFAULT_PREFS.names).toBe("selected");
    expect(DEFAULT_PREFS.cameraFollow).toBe(true);
    // Speaking into the partner's words: as the device suggests, until somebody chooses; anything else stored falls back.
    expect(DEFAULT_PREFS.talkOver).toBe("auto");
    expect(parsePrefs(JSON.stringify({ talkOver: "on" })).talkOver).toBe("on");
    expect(parsePrefs(JSON.stringify({ talkOver: "always" })).talkOver).toBe("auto");
    // The agent itself in a human voice is the default; the speech model that only chats and the device's voice are choices.
    expect(DEFAULT_PREFS.talkVoice).toBe("agent");
    expect(parsePrefs(JSON.stringify({ talkVoice: "browser" })).talkVoice).toBe("browser");
    expect(parsePrefs(JSON.stringify({ talkVoice: "chat" })).talkVoice).toBe("chat");
    // What an earlier version stored ("human": the speech model) and anything unknown fall back to the default.
    expect(parsePrefs(JSON.stringify({ talkVoice: "human" })).talkVoice).toBe("agent");
    expect(parsePrefs(JSON.stringify({ talkVoice: "robot" })).talkVoice).toBe("agent");
    expect(DEFAULT_PREFS.talkLanguage).toBe("de");
    expect(parsePrefs(JSON.stringify({ talkLanguage: "ja" })).talkLanguage).toBe("ja");
    expect(parsePrefs(JSON.stringify({ talkLanguage: "tlh" })).talkLanguage).toBe("de");
    // What the older field stored, also unchosen, is not taken over: everybody starts once with the quiet default.
    expect(parsePrefs(JSON.stringify({ labels: "all" })).names).toBe("selected");
    expect(parsePrefs(JSON.stringify({ names: "work", cameraFollow: false }))).toMatchObject({ names: "work", cameraFollow: false });
    expect(parsePrefs(JSON.stringify({ names: "loud", cameraFollow: "no" }))).toMatchObject({ names: "selected", cameraFollow: true });
  });

  it("keeps a known text size and falls back to normal", () => {
    expect(DEFAULT_PREFS.textSize).toBe("normal");
    expect(parsePrefs(JSON.stringify({ textSize: "compact" })).textSize).toBe("compact");
    expect(parsePrefs(JSON.stringify({ textSize: "huge" })).textSize).toBe("normal");
  });
});

describe("who wears a name tag", () => {
  const base = { selected: false, hovered: false, busy: false };
  it("shows only the selection and the pointer by default", () => {
    expect(wearsName({ mode: "selected", ...base })).toBe(false);
    expect(wearsName({ mode: "selected", ...base, busy: true })).toBe(false);
    expect(wearsName({ mode: "selected", ...base, selected: true })).toBe(true);
    expect(wearsName({ mode: "selected", ...base, hovered: true })).toBe(true);
  });

  it("adds who is busy, or names everybody, or nobody", () => {
    expect(wearsName({ mode: "work", ...base, busy: true })).toBe(true);
    expect(wearsName({ mode: "work", ...base })).toBe(false);
    expect(wearsName({ mode: "work", ...base, hovered: true })).toBe(true);
    expect(wearsName({ mode: "all", ...base })).toBe(true);
    expect(wearsName({ mode: "none", ...base, selected: true, hovered: true, busy: true })).toBe(false);
  });
});
