import { describe, expect, it } from "vitest";
import {
  advance,
  argumentHint,
  ACTION_LIFE_MS,
  BUBBLE_CHARS,
  BUBBLE_EXIT_MS,
  BUBBLE_LIFE_MS,
  BUBBLE_STEP_MS,
  bubbleOfEvent,
  bubblesOf,
  bubblesOfEvent,
  bubblesByPerson,
  cut,
  endsWriting,
  enqueue,
  MAX_QUEUED,
  MAX_SHOWN,
  handoffSpeaker,
  OWNER,
  passes,
  split,
  withAsks,
  type Bubble,
  type BubbleState,
} from "../apps/office/src/features/agents/ui/bubbles/bubbles.ts";
import { defaultRecipients, followSelection, recipientLabel, runsFor, toggleRecipient } from "../apps/office/src/features/agents/ui/command/recipients.ts";
import { bubbleFilterOf } from "../apps/office/src/features/agents/ui/bubbles/filter.ts";
import { DEFAULT_PREFS, parsePrefs, speakersOf, withSpeakers } from "../apps/office/src/features/agents/ui/hud/stagePrefs.ts";

const bubble = (id: number, text = `Satz ${id}`, agentId = "chef"): Bubble => ({ id, agentId, kind: "speech", tone: "speech", text });

describe("speech bubbles from events", () => {
  it("cuts long text at a word and keeps short text", () => {
    expect(cut("  kurz  und\n gut ")).toBe("kurz und gut");
    const long = cut("wort ".repeat(60), 40);
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith("…")).toBe(true);
    expect(long).not.toMatch(/ …$/);
  });

  it("says what a tool works on", () => {
    expect(argumentHint('{"path":"README.md","limit":4}')).toBe("README.md");
    expect(argumentHint("kein json")).toBe("");
    expect(bubbleOfEvent("tool_call", { tool: "repo_read_file", args: '{"path":"a.ts"}' })).toEqual({ kind: "action", tone: "tool", text: "repo_read_file · a.ts" });
    expect(bubbleOfEvent("coder_step", { kind: "tool_call", tool: "Edit", args: { file_path: "b.ts" } })?.text).toBe("Edit · b.ts");
  });

  it("turns speech, orders and trouble into bubbles and leaves the rest out", () => {
    expect(bubbleOfEvent("message", { text: "Fertig." })).toMatchObject({ kind: "speech", text: "Fertig." });
    expect(bubbleOfEvent("coder_step", { kind: "text", text: "Ich lese." })).toMatchObject({ kind: "speech" });
    expect(bubbleOfEvent("user_message", { text: "Mach das" })).toMatchObject({ kind: "order", tone: "order" });
    expect(bubbleOfEvent("user_message", { text: "[System] Freigabe erteilt" })).toBeNull();
    expect(bubbleOfEvent("approval_requested", { summary: "Deploy" })).toMatchObject({ kind: "status", tone: "alert", text: "Braucht deine Freigabe: Deploy" });
    expect(bubbleOfEvent("model_result", {})).toBeNull();
    expect(bubbleOfEvent("thinking", { step: 1 })).toBeNull();
    expect(bubbleOfEvent("coder_step", { kind: "usage" })).toBeNull();
    expect(bubblesOf({ id: 1, ts: 0, type: "message", data: { text: "ohne Agent" } }, () => 1)).toEqual([]);
  });

  it("says a long text in several bubbles, broken at sentences and lines", () => {
    expect(split("Kurz und gut.")).toEqual(["Kurz und gut."]);
    const text = "Erster Satz mit etwas Inhalt. Zweiter Satz, der noch dazu passt.\n\n- Ein Punkt der Liste\n- Noch ein Punkt\n\n" + "wort ".repeat(60);
    const parts = split(text, 10);
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.every((part) => part.length <= BUBBLE_CHARS)).toBe(true);
    expect(parts[0]).toBe("Erster Satz mit etwas Inhalt. Zweiter Satz, der noch dazu passt. Ein Punkt der Liste Noch ein Punkt");
    // Nothing is lost on the way.
    expect(parts.join(" ").replace(/\s+/g, " ")).toContain("wort wort wort");
    const few = split(text, 2);
    expect(few).toHaveLength(2);
    expect(few[1]?.endsWith("…")).toBe(true);
    let id = 0;
    const said = bubblesOf({ id: 1, ts: 0, type: "message", agentId: "chef", projectId: "p", data: { text } }, () => (id += 1), "chef", 3);
    expect(said.map((entry) => [entry.id, entry.agentId, entry.projectId, entry.kind])).toEqual([[1, "chef", "p", "speech"], [2, "chef", "p", "speech"], [3, "chef", "p", "speech"]]);
  });

  it("names whom something is said to", () => {
    const handover = { phase: "workflow", step: "plan", from: "chef", to: "product-owner" };
    expect(bubblesOfEvent("agent_handoff", handover)).toEqual([{ kind: "speech", tone: "speech", text: "Du bist dran: Planung.", to: "product-owner" }]);
    expect(handoffSpeaker(handover)).toBe("chef");
    const order = { phase: "accepted", from: OWNER, to: "developer" };
    expect(bubblesOfEvent("agent_handoff", order)).toMatchObject([{ kind: "order", tone: "order" }]);
    expect(handoffSpeaker(order)).toBe("developer");
    expect(bubblesOfEvent("agent_handoff", { ...order, phase: "failed" })).toEqual([]);
    expect(bubblesOfEvent("agent_handoff", { phase: "workflow", step: "intake", from: null, to: "chef" })).toEqual([]);
    const asked = bubblesOfEvent("tool_call", { tool: "ask_owner", args: JSON.stringify({ questions: [{ question: "Mit Login?" }, { question: "Auch mobil?", why: "Aufwand" }] }) });
    expect(asked).toEqual([
      { kind: "speech", tone: "speech", text: "Mit Login?", to: OWNER },
      { kind: "speech", tone: "speech", text: "Auch mobil?", to: OWNER },
    ]);
  });
});

describe("bubbles one after another", () => {
  it("shows one bubble per step, drops old ones and keeps the newest few", () => {
    let state: BubbleState = {};
    for (let id = 1; id <= 3; id += 1) state = enqueue(state, bubble(id));
    state = advance(state, 10_000);
    expect(state.chef?.shown.map((entry) => entry.id)).toEqual([1]);
    expect(advance(state, 10_000 + BUBBLE_STEP_MS - 1)).toBe(state);
    state = advance(state, 10_000 + BUBBLE_STEP_MS);
    expect(state.chef?.shown.map((entry) => entry.id)).toEqual([1, 2]);
    state = advance(state, 10_000 + 2 * BUBBLE_STEP_MS);
    expect(state.chef?.shown.map((entry) => entry.id)).toEqual([1, 2, 3]);
    // They stay to be read, are on their way out for a moment, and leave from the top.
    state = advance(state, 10_000 + BUBBLE_LIFE_MS - BUBBLE_EXIT_MS);
    expect(state.chef?.shown.map((entry) => [entry.id, entry.leaving ?? false])).toEqual([[1, true], [2, false], [3, false]]);
    state = advance(state, 10_000 + BUBBLE_LIFE_MS);
    expect(state.chef?.shown.map((entry) => entry.id)).toEqual([2, 3]);
    state = advance(state, 10_000 + 3 * BUBBLE_LIFE_MS);
    expect(state).toEqual({});
  });

  it("lets nothing leave before what is above it, and shows at once what was read while written", () => {
    let state: BubbleState = enqueue({}, bubble(1));
    state = advance(state, 10_000);
    state = enqueue(state, { ...bubble(2, "Read · a.ts"), kind: "action", tone: "tool" });
    state = advance(state, 10_000 + BUBBLE_STEP_MS);
    const [speech, action] = state.chef?.shown ?? [];
    expect(ACTION_LIFE_MS).toBeLessThan(BUBBLE_LIFE_MS);
    expect(action?.leaveAt).toBeGreaterThan(speech?.leaveAt ?? 0);

    let read: BubbleState = {};
    for (let id = 1; id <= 3; id += 1) read = enqueue(read, { ...bubble(id), settled: true });
    read = advance(read, 2_000);
    expect(read.chef?.shown.map((entry) => entry.id)).toEqual([1, 2, 3]);
    expect(read.chef?.queue).toEqual([]);
  });

  it("forgets what waits too long and says the same thing once", () => {
    let state: BubbleState = {};
    for (let id = 1; id <= MAX_QUEUED + 3; id += 1) state = enqueue(state, bubble(id));
    expect(state.chef?.queue.map((entry) => entry.id)).toEqual(Array.from({ length: MAX_QUEUED }, (_, index) => index + 4));
    expect(enqueue(state, bubble(99, `Satz ${MAX_QUEUED + 3}`))).toBe(state);
  });

  it("never shows more than a few over one head", () => {
    let state: BubbleState = {};
    for (let id = 1; id <= MAX_SHOWN + 1; id += 1) state = enqueue(state, bubble(id));
    for (let step = 0; step <= MAX_SHOWN; step += 1) state = advance(state, 1_000 + step * BUBBLE_STEP_MS);
    // The one too many is on its way out and gone a moment later.
    expect(state.chef?.shown.map((entry) => entry.leaving ?? false)).toEqual([true, ...Array.from({ length: MAX_SHOWN }, () => false)]);
    state = advance(state, 1_000 + MAX_SHOWN * BUBBLE_STEP_MS + BUBBLE_EXIT_MS);
    expect(state.chef?.shown).toHaveLength(MAX_SHOWN);
  });

  it("filters by kind, agent and selection, and shows the developer at his seat", () => {
    const filter = { kinds: ["speech", "status"] as const, muted: ["reviewer"], onlySelected: false };
    expect(passes(filter, "chef", "speech", null)).toBe(true);
    expect(passes(filter, "chef", "action", null)).toBe(false);
    expect(passes(filter, "reviewer", "speech", null)).toBe(false);
    expect(passes({ ...filter, onlySelected: true }, "chef", "speech", "developer")).toBe(false);
    expect(passes({ ...filter, onlySelected: true }, "chef", "speech", null)).toBe(true);

    let state: BubbleState = enqueue({}, bubble(1, "Hallo", "developer@cloud"));
    state = advance(state, 5_000);
    expect(Object.keys(bubblesByPerson(state, filter, null))).toEqual(["developer@cloud"]);
    // An agent's id mutes it at every seat, a person's only there.
    expect(passes({ ...filter, muted: ["developer"] }, "developer@cloud", "speech", null)).toBe(false);
    expect(passes({ ...filter, muted: ["developer@node:1"] }, "developer@cloud", "speech", null)).toBe(true);
  });

  it("speaks only for the selection when everybody else is silent", () => {
    const filter = bubbleFilterOf({ ...DEFAULT_PREFS, ...withSpeakers("selected") })!;
    expect(passes(filter, "chef", "speech", null)).toBe(false);
    expect(passes(filter, "chef", "speech", "chef")).toBe(true);
    expect(passes(filter, "reviewer", "speech", "chef")).toBe(false);
    expect(bubbleFilterOf({ ...DEFAULT_PREFS, ...withSpeakers("none") })).toBeNull();
    for (const speakers of ["all", "selected", "none"] as const) expect(speakersOf(parsePrefs(JSON.stringify(withSpeakers(speakers))))).toBe(speakers);
  });

  it("shows a text that is still being written in bubbles, after what was said", () => {
    const filter = bubbleFilterOf({ ...DEFAULT_PREFS, ...withSpeakers("all") })!;
    const state = advance(enqueue({}, bubble(1)), 5_000);
    const writing = { chef: { text: "Ich lese gerade", at: 1 } };
    expect(bubblesByPerson(state, filter, null, writing).chef?.map((entry) => [entry.text, entry.writing ?? false])).toEqual([["Satz 1", false], ["Ich lese gerade", true]]);
    expect(bubblesByPerson(state, { ...filter, writing: false }, null, writing).chef).toHaveLength(1);
    const long = bubblesByPerson({}, filter, null, { chef: { text: "Ein ganzer Satz steht schon da. ".repeat(12) + "Und der letzte wächst", at: 1 } }).chef ?? [];
    expect(long).toHaveLength(MAX_SHOWN);
    expect(long.map((entry) => entry.writing)).toEqual([false, false, false, false, true]);
    expect(long.at(-1)?.text.endsWith("Und der letzte wächst")).toBe(true);
    const asked = withAsks({ chef: [{ ...bubble(1), bornAt: 1, kind: "status" }] }, { chef: [{ id: "a", action: "x", summary: "PR öffnen", projectId: "p" }], reviewer: [] });
    expect(asked.chef).toMatchObject([{ text: "Wartet auf deine Freigabe: PR öffnen", sticky: true, projectId: "p" }]);
    expect(asked.reviewer).toBeUndefined();
    expect(endsWriting("message", {})).toBe(true);
    expect(endsWriting("coder_step", { kind: "usage" })).toBe(false);
  });

  it("are off until switched on, and a stored filter is read safely", () => {
    expect(DEFAULT_PREFS.bubbles).toBe(false);
    expect(parsePrefs(JSON.stringify({ bubbles: true, bubbleKinds: ["speech", "nonsense"], bubbleMuted: ["chef", 3, "bad id!"] }))).toMatchObject({
      bubbles: true,
      bubbleKinds: ["speech"],
      bubbleMuted: ["chef"],
      bubbleOnlySelected: false,
    });
  });
});

describe("recipients of the central input", () => {
  const team = [
    { id: "chef", name: "Chef-Agent" },
    { id: "developer", name: "Entwickler" },
    { id: "reviewer", name: "QA-Reviewer" },
  ];

  it("starts with the selection, otherwise the chef", () => {
    expect(defaultRecipients(team, "reviewer")).toEqual(["reviewer"]);
    expect(defaultRecipients(team, null)).toEqual(["chef"]);
    expect(defaultRecipients(team, "seat-x")).toEqual(["chef"]);
  });

  it("puts groups together; the whole team is one run of the chef, a list of everybody is a run each", () => {
    let value = toggleRecipient(["chef"], "developer", team);
    expect(value).toEqual(["chef", "developer"]);
    expect(recipientLabel(value, team)).toBe("Chef-Agent +1");
    expect(runsFor(value, team)).toBe(2);
    value = toggleRecipient(value, "reviewer", team);
    expect(value).toEqual(["chef", "developer", "reviewer"]);
    expect(runsFor(value, team)).toBe(3);
    expect(recipientLabel("all", team)).toBe("Alle über den Chef");
    expect(runsFor("all", team)).toBe(1);
    expect(toggleRecipient("all", "reviewer", team)).toEqual(["reviewer"]);
    expect(toggleRecipient(["chef"], "chef", team)).toEqual([]);
  });

  it("lets a single recipient follow the selection, but keeps a group", () => {
    expect(followSelection(["chef"], team, "developer")).toEqual(["developer"]);
    expect(followSelection(["chef", "reviewer"], team, "developer")).toEqual(["chef", "reviewer"]);
    expect(followSelection("all", team, "developer")).toBe("all");
    expect(followSelection(["chef"], team, null)).toEqual(["chef"]);
  });
});
