import { describe, expect, it } from "vitest";
import {
  advance,
  argumentHint,
  BUBBLE_CHARS,
  BUBBLE_EXIT_MS,
  BUBBLE_HOLD_MS,
  BUBBLE_PAUSE_MS,
  BUBBLE_QUICK_PAUSE_MS,
  BUBBLE_RISE_MS,
  bubbleOfEvent,
  bubblesOf,
  bubblesOfEvent,
  bubblesByPerson,
  COMPACT_ROWS,
  cut,
  goalOf,
  endsWriting,
  enqueue,
  extend,
  MAX_QUEUED,
  MAX_SHOWN,
  handoffSpeaker,
  ownWords,
  OWNER,
  passes,
  sentences,
  settle,
  split,
  withAsks,
  writeMs,
  type Bubble,
  type BubbleState,
} from "../apps/office/src/features/agents/ui/bubbles/bubbles.ts";
import { defaultRecipients, followSelection, recipientLabel, runsFor, toggleRecipient } from "../apps/office/src/features/agents/ui/command/recipients.ts";
import { bubbleFilterOf } from "../apps/office/src/features/agents/ui/bubbles/filter.ts";
import { actionLine } from "../apps/office/src/features/agents/ui/bubbles/actions.ts";
import { doingAfter, doingOfEvent, writingNow } from "../apps/office/src/features/agents/ui/bubbles/doing.ts";
import { newVoice, release, speak, unsaid, wordsOf, written, type Voice } from "../apps/office/src/features/agents/ui/bubbles/voice.ts";
import { DEFAULT_PREFS, parsePrefs, speakersOf, withSpeakers } from "../apps/office/src/features/agents/ui/hud/stagePrefs.ts";

const bubble = (id: number, text = `Satz ${id}`, agentId = "chef"): Bubble => ({ id, agentId, kind: "speech", tone: "speech", text });
/** From one line appearing to the next: it is written, then read. */
const STEP = writeMs("Satz 1".length) + BUBBLE_PAUSE_MS;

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
    expect(bubbleOfEvent("tool_call", { tool: "repo_read_file", args: '{"path":"a.ts"}' })).toEqual({ kind: "action", tone: "tool", text: "liest a.ts" });
    expect(bubbleOfEvent("coder_step", { kind: "tool_call", tool: "Edit", args: { file_path: "src/b.ts" } })?.text).toBe("ändert b.ts");
  });

  it("says what a tool does in a few words", () => {
    expect(actionLine("Read", { file_path: "apps/site/app/page.tsx" })).toBe("liest app/page.tsx");
    expect(actionLine("Grep", '{"pattern":"useDoing"}')).toBe("sucht „useDoing“");
    expect(actionLine("repo_commit_files", { files: [{}, {}, {}] })).toBe("committet 3 Dateien");
    expect(actionLine("repo_open_pull_request", { title: "Blasen kompakt" })).toBe("öffnet Pull Request: Blasen kompakt");
    expect(actionLine("WebFetch", { url: "https://www.example.com/a" })).toBe("liest example.com");
    expect(actionLine("mcp__github__create_issue", {}, "Titel")).toBe("nutzt create issue · Titel");
    expect(actionLine(undefined, {})).toBe("nutzt ein Werkzeug");
  });

  it("leads a click where the bubble is about", () => {
    const [approval] = bubblesOfEvent("approval_requested", { summary: "Deploy" });
    expect(approval && goalOf(approval)).toBe("approvals");
    const [error] = bubblesOfEvent("error", { message: "kaputt" });
    expect(error && goalOf(error)).toBe("log");
    const said = bubblesOf({ id: 1, ts: 0, type: "message", agentId: "chef", threadId: "t1", data: { text: "Fertig." } }, () => 1);
    expect(said[0] && goalOf(said[0])).toBe("thread");
    expect(goalOf({ kind: "speech" })).toBe("log");
  });

  it("knows what somebody does now, and keeps it until something else", () => {
    const event = (type: string, data: Record<string, unknown>, threadId = "t1") => ({ id: 1, ts: 0, type, agentId: "chef", threadId, data });
    let doing = doingAfter({}, event("tool_call", { tool: "Read", args: { file_path: "a.ts" } }), "chef", 1);
    expect(doing.chef).toMatchObject({ text: "liest a.ts", goal: "log", threadId: "t1", at: 1 });
    expect(doingAfter(doing, event("tool_result", {}), "chef", 2)).toBe(doing);
    doing = writingNow(doing, "chef", "t1", 3);
    expect(doing.chef).toMatchObject({ text: "schreibt eine Antwort", goal: "thread" });
    expect(writingNow(doing, "chef", "t1", 4)).toBe(doing);
    doing = doingAfter(doing, event("approval_requested", { summary: "Deploy" }), "chef", 5);
    expect(doing.chef).toMatchObject({ goal: "approvals", tone: "alert" });
    expect(doingOfEvent("user_message", { text: "[System] Freigabe erteilt" })).toBeNull();
    // Busy models are a wait, not a red error.
    expect(doingOfEvent("models_busy", { message: 'Alle passenden Modelle sind gerade ausgelastet für "coder", frühestens wieder in 7 min.' })).toEqual({ text: "wartet auf ein freies Modell (ca. 7 min)", tone: "tool", goal: "log" });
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
    const text = "Erster Satz mit etwas Inhalt. Zweiter Satz, der noch dazu passt.\n\n- Ein Punkt der Liste\n- Noch ein Punkt\n\n" + "wort ".repeat(120);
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

  it("shows Ugur's own words, without the note the office adds for the agent", () => {
    expect(ownWords("Mach das.\n\n(An das ganze Team gerichtet. Du verteilst: beantworte selbst, was du kannst. Team: A, B.)")).toBe("Mach das.");
    expect(ownWords("Mach das.\n\n(Ging auch an: Entwickler.)")).toBe("Mach das.");
    expect(ownWords("Mach das (bitte).")).toBe("Mach das (bitte).");
    expect(bubblesOfEvent("user_message", { text: "Bereite das Release vor.\n\n(Ging auch an: QA.)" })).toEqual([{ kind: "order", tone: "order", text: "Bereite das Release vor." }]);
  });

  it("names whom something is said to", () => {
    const handover = { phase: "workflow", step: "plan", from: "chef", to: "product-owner" };
    expect(bubblesOfEvent("agent_handoff", handover)).toEqual([{ kind: "speech", tone: "speech", text: "Du bist dran: Planung.", to: "product-owner" }]);
    expect(handoffSpeaker(handover)).toBe("chef");
    const order = { phase: "accepted", from: OWNER, to: "developer" };
    expect(bubblesOfEvent("agent_handoff", order)).toMatchObject([{ kind: "order", tone: "order" }]);
    expect(handoffSpeaker(order)).toBe("developer");
    expect(bubblesOfEvent("agent_handoff", { ...order, phase: "failed" })).toEqual([]);
    // Handed on from a conversation (orchestration plan O2): said with what it is.
    expect(bubblesOfEvent("agent_handoff", { phase: "delegation", from: "chef", to: "developer", brief: "Tippfehler im Footer" })).toEqual([{ kind: "speech", tone: "speech", text: "Übernimm bitte: Tippfehler im Footer", to: "developer" }]);
    expect(bubblesOfEvent("agent_handoff", { phase: "workflow", step: "intake", from: null, to: "chef" })).toEqual([]);
    const asked = bubblesOfEvent("tool_call", { tool: "ask_owner", args: JSON.stringify({ questions: [{ question: "Mit Login?" }, { question: "Auch mobil?", why: "Aufwand" }] }) });
    expect(asked).toEqual([
      { kind: "speech", tone: "speech", text: "Mit Login?", to: OWNER },
      { kind: "speech", tone: "speech", text: "Auch mobil?", to: OWNER },
    ]);
  });
});

describe("bubbles one after another", () => {
  it("shows one bubble after the other, each once the one before is written and read, pushing the others up a row", () => {
    let state: BubbleState = {};
    for (let id = 1; id <= 3; id += 1) state = enqueue(state, bubble(id));
    state = advance(state, 10_000);
    expect(state.chef?.shown.map((entry) => [entry.id, entry.row])).toEqual([[1, 0]]);
    expect(advance(state, 10_000 + STEP - 1)).toBe(state);
    state = advance(state, 10_000 + STEP);
    state = advance(state, 10_000 + 2 * STEP);
    expect(state.chef?.shown.map((entry) => [entry.id, entry.row])).toEqual([[1, 2], [2, 1], [3, 0]]);
  });

  it("gives a long line the time it takes to write, and hurries when much is waiting or the words are Ugur's own", () => {
    const long = "wort ".repeat(50).trim();
    let state: BubbleState = advance(enqueue(enqueue({}, bubble(1, long)), bubble(2)), 10_000);
    expect(advance(state, 10_000 + writeMs(long.length) + BUBBLE_PAUSE_MS - 1)).toBe(state);
    state = advance(state, 10_000 + writeMs(long.length) + BUBBLE_PAUSE_MS);
    expect(state.chef?.shown.map((entry) => entry.id)).toEqual([1, 2]);
    expect(writeMs(long.length)).toBeGreaterThan(2_000);

    let busy: BubbleState = {};
    for (let id = 1; id <= 6; id += 1) busy = enqueue(busy, bubble(id));
    busy = advance(busy, 10_000);
    expect(busy.chef?.shown[0]?.quick).toBe(true);
    busy = advance(busy, 10_000 + writeMs("Satz 1".length, true) + BUBBLE_QUICK_PAUSE_MS);
    expect(busy.chef?.shown.map((entry) => entry.id)).toEqual([1, 2]);
    const order = advance(enqueue({}, { ...bubble(1), kind: "order", tone: "order" }), 10_000);
    expect(order.chef?.shown[0]?.quick).toBe(true);
  });

  it("stays for a while, then moves up row by row by itself and leaves at the top", () => {
    let state: BubbleState = advance(enqueue({}, bubble(1)), 10_000);
    // It stays where it appeared for a while, counted from when it is written.
    const written = 10_000 + writeMs("Satz 1".length);
    expect(advance(state, written + BUBBLE_HOLD_MS - 1)).toBe(state);
    state = advance(state, written + BUBBLE_HOLD_MS);
    expect(state.chef?.shown[0]?.row).toBe(1);
    // From then on in a beat.
    let now = written + BUBBLE_HOLD_MS;
    expect(advance(state, now + BUBBLE_RISE_MS - 1)).toBe(state);
    for (let row = 2; row < MAX_SHOWN; row += 1) {
      state = advance(state, (now += BUBBLE_RISE_MS));
      expect(state.chef?.shown[0]).toMatchObject({ row });
      expect(state.chef?.shown[0]?.leaving).toBeUndefined();
    }
    // Past the last row it is on its way out, and gone a moment later.
    state = advance(state, (now += BUBBLE_RISE_MS));
    expect(state.chef?.shown[0]).toMatchObject({ row: MAX_SHOWN, leaving: true });
    expect(advance(state, now + BUBBLE_EXIT_MS)).toEqual({});
  });

  it("keeps the room a line gained when the next one comes", () => {
    let state: BubbleState = advance(enqueue({}, bubble(1)), 10_000);
    state = advance(state, 20_000);
    state = advance(enqueue(state, bubble(2)), 20_000 + STEP);
    expect(state.chef?.shown.map((entry) => [entry.id, entry.row])).toEqual([[1, 2], [2, 0]]);
  });

  it("lets a line say more while it waits or still stands just over the head, and not once it has moved on", () => {
    let state: BubbleState = enqueue(enqueue({}, bubble(1)), bubble(2));
    // Waiting: the words are simply more.
    state = extend(state, "chef", 2, "Satz 2 und mehr", 0);
    expect(state.chef?.queue.map((entry) => entry.text)).toEqual(["Satz 1", "Satz 2 und mehr"]);
    state = advance(state, 10_000);
    // Shown, but not the newest of the queue's end: line 1 is the newest over the head.
    const more = extend(state, "chef", 1, "Satz 1 geht weiter", 10_000);
    expect(more.chef?.shown[0]?.text).toBe("Satz 1 geht weiter");
    // The next one waits for the longer writing.
    expect(more.chef?.writtenAt).toBe(10_000 + writeMs("Satz 1 geht weiter".length));
    const on = advance(more, 30_000);
    expect(on.chef?.shown.map((entry) => entry.id)).toEqual([1, 2]);
    expect(extend(on, "chef", 1, "zu spät", 30_000)).toBe(on);
    expect(extend(on, "nobody", 1, "x", 0)).toBe(on);
  });

  it("forgets what waits too long and says the same thing once", () => {
    let state: BubbleState = {};
    for (let id = 1; id <= MAX_QUEUED + 3; id += 1) state = enqueue(state, bubble(id));
    expect(state.chef?.queue.map((entry) => entry.id)).toEqual(Array.from({ length: MAX_QUEUED }, (_, index) => index + 4));
    expect(enqueue(state, bubble(99, `Satz ${MAX_QUEUED + 3}`))).toBe(state);
  });

  it("never shows more rows than fit over one head", () => {
    let state: BubbleState = {};
    let now = 1_000;
    for (let id = 1; id <= MAX_SHOWN + 1; id += 1) state = advance(enqueue(state, bubble(id)), (now += 2_000));
    // The one too many is on its way out and gone a moment later.
    expect(state.chef?.shown.map((entry) => entry.leaving ?? false)).toEqual([true, ...Array.from({ length: MAX_SHOWN }, () => false)]);
    state = advance(state, now + BUBBLE_EXIT_MS);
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

  it("shows only the newest few lines when compact, and compact is the default", () => {
    expect(bubbleFilterOf(DEFAULT_PREFS)?.compact).toBe(true);
    const filter = bubbleFilterOf({ ...DEFAULT_PREFS, ...withSpeakers("all") })!;
    expect(parsePrefs(JSON.stringify({ bubbleDensity: "chat" })).bubbleDensity).toBe("chat");
    expect(parsePrefs(JSON.stringify({ bubbleDensity: "laut" })).bubbleDensity).toBe("compact");
    let state: BubbleState = {};
    let now = 10_000;
    for (let id = 1; id <= 6; id += 1) state = advance(enqueue(state, bubble(id)), (now += 2_000));
    expect(bubblesByPerson(state, filter, null).chef?.map((entry) => entry.id)).toEqual([4, 5, 6].slice(-COMPACT_ROWS));
    expect(bubblesByPerson(state, { ...filter, compact: false }, null).chef).toHaveLength(6);
    const asked = withAsks(bubblesByPerson(state, filter, null), { chef: [{ id: "a", action: "x", summary: "Deploy" }] }, true);
    expect(asked.chef).toHaveLength(COMPACT_ROWS);
    expect(asked.chef?.at(-1)).toMatchObject({ sticky: true, goal: "approvals" });
  });

  it("speaks only for the selection when everybody else is silent", () => {
    const filter = bubbleFilterOf({ ...DEFAULT_PREFS, ...withSpeakers("selected") })!;
    expect(passes(filter, "chef", "speech", null)).toBe(false);
    expect(passes(filter, "chef", "speech", "chef")).toBe(true);
    expect(passes(filter, "reviewer", "speech", "chef")).toBe(false);
    expect(bubbleFilterOf({ ...DEFAULT_PREFS, ...withSpeakers("none") })).toBeNull();
    for (const speakers of ["all", "selected", "none"] as const) expect(speakersOf(parsePrefs(JSON.stringify(withSpeakers(speakers))))).toBe(speakers);
  });

  it("says an approval that waits until it is decided, and knows when written text is stored", () => {
    const asked = withAsks({ chef: [{ ...bubble(1), bornAt: 1, kind: "status" }] }, { chef: [{ id: "a", action: "x", summary: "PR öffnen", projectId: "p" }], reviewer: [] });
    expect(asked.chef).toMatchObject([{ text: "Wartet auf deine Freigabe: PR öffnen", sticky: true, projectId: "p" }]);
    expect(asked.reviewer).toBeUndefined();
    expect(endsWriting("message", {})).toBe(true);
    expect(endsWriting("coder_step", { kind: "usage" })).toBe(false);
    // The step of an answer has no text of its own: the answer follows as a message, the written text stays until then.
    expect(endsWriting("model_result", { step: 1 })).toBe(false);
    expect(endsWriting("model_result", { step: 1, text: "Ich schaue nach." })).toBe(true);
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

describe("text said while it is written", () => {
  /** A speaker as the office drives it: text arrives in bursts, the stored event at the end. */
  function speaker(max = 6) {
    let id = 0;
    let state: BubbleState = {};
    let voice: Voice = newVoice("chef", null, 0);
    const line = (text: string): Bubble => ({ id: (id += 1), agentId: "chef", kind: "speech", tone: "speech", text });
    const say = (all: boolean, more = "") => {
      const { ready, rest } = release(voice.rest, all);
      const said = speak(state, { ...voice, rest }, sentences(more ? `${ready}\n${more}` : ready), line, max, 0);
      state = said.state;
      voice = said.voice;
    };
    return {
      write: (text: string) => {
        voice = written(voice, text, 0);
        say(false);
      },
      store: (text: string) => {
        const missing = unsaid(voice.all, text);
        if (missing !== null) say(true, missing);
        return missing;
      },
      lines: () => [...(state.chef?.shown ?? []), ...(state.chef?.queue ?? [])].map((entry) => entry.text),
      show: (now: number) => void (state = advance(state, now)),
      voice: () => voice,
    };
  }

  it("says a sentence when it has ended, and keeps what is not finished", () => {
    expect(release("Erster Satz. Zweiter Sa")).toEqual({ ready: "Erster Satz. ", rest: "Zweiter Sa" });
    expect(release("Version 3.5 ist")).toEqual({ ready: "", rest: "Version 3.5 ist" });
    expect(release("Eine Zeile\nund mehr")).toEqual({ ready: "Eine Zeile\n", rest: "und mehr" });
    expect(release("Zweiter Sa", true)).toEqual({ ready: "Zweiter Sa", rest: "" });
    // The number of a list waits for its point, so it never stands alone at the end of a line.
    expect(release("Drei Dinge: 1. Das Chan")).toEqual({ ready: "Drei Dinge: ", rest: "1. Das Chan" });
    expect(sentences("Drei Dinge: 1. Das Changelog fehlt. 2. Die Version auch.")).toEqual(["Drei Dinge:", "1. Das Changelog fehlt.", "2. Die Version auch."]);
    // A sentence longer than a whole line does not wait for its end: its finished words are said.
    const endless = "wort ".repeat(80) + "halb";
    expect(release(endless)).toEqual({ ready: "wort ".repeat(80), rest: "halb" });
  });

  it("tells a text once: bursts become lines sentence by sentence, and the stored text adds nothing", () => {
    const chef = speaker();
    chef.write("Ich habe mir das Release ange");
    expect(chef.lines()).toEqual([]);
    chef.write("sehen. Drei Dinge sind noch offen. Das Chan");
    expect(chef.lines()).toEqual(["Ich habe mir das Release angesehen. Drei Dinge sind noch offen."]);
    chef.write("gelog fehlt.");
    // The last sentence has no end yet; the event that stores the text ends it.
    expect(chef.lines()).toHaveLength(1);
    expect(chef.store("Ich habe mir das Release angesehen. Drei Dinge sind noch offen. Das Changelog fehlt.")).toBe("");
    expect(chef.lines()).toEqual(["Ich habe mir das Release angesehen. Drei Dinge sind noch offen. Das Changelog fehlt."]);
  });

  it("never changes words that were said: a line only gets longer, and a full one is followed by the next", () => {
    const chef = speaker();
    const sentence = "Dieser Satz hat ungefähr sechzig Zeichen und endet mit Punkt. ";
    const seen: string[][] = [];
    for (let burst = 0; burst < 12; burst += 1) {
      chef.write(sentence);
      seen.push(chef.lines());
    }
    for (let index = 1; index < seen.length; index += 1) {
      const before = seen[index - 1] ?? [];
      const after = seen[index] ?? [];
      expect(after.length).toBeGreaterThanOrEqual(before.length);
      before.forEach((text, line) => expect(after[line]?.startsWith(text)).toBe(true));
    }
    expect(chef.lines().every((text) => text.length <= BUBBLE_CHARS)).toBe(true);
    expect(chef.lines().length).toBeGreaterThan(2);
  });

  it("fills a line that already stands over the head before it opens the next", () => {
    const chef = speaker();
    chef.write("Drei Dinge sind noch offen:\n\n");
    chef.show(10_000);
    chef.write("1. Das Changelog fehlt. 2. Die Version steht noch auf der Vorabversion. ");
    expect(chef.lines()).toEqual(["Drei Dinge sind noch offen: 1. Das Changelog fehlt. 2. Die Version steht noch auf der Vorabversion."]);
  });

  it("opens the next line once the newest has moved on, and ends a long text open", () => {
    const chef = speaker(2);
    chef.write("Eins. ");
    chef.show(10_000);
    chef.show(40_000);
    // The line moved up by itself: what comes now is a new line, not more of the old one.
    chef.write("Zwei. ");
    expect(chef.lines()).toEqual(["Eins.", "Zwei."]);
    chef.write(("wort ".repeat(55) + "Ende. ").repeat(3));
    expect(chef.lines()).toHaveLength(2);
    expect(chef.lines()[1]?.endsWith(" …")).toBe(true);
    chef.write("Noch mehr. ");
    expect(chef.lines()).toHaveLength(2);
  });

  it("adds what the live text missed, and knows another text", () => {
    expect(unsaid("Ich schaue", "Ich schaue nach. Dann melde ich mich.")).toBe("nach. Dann melde ich mich.");
    expect(unsaid("**Fertig.**\n\n- Punkt eins", "Fertig.\n- Punkt eins")).toBe("");
    // Stored text cut at its end, or live text that began in the middle, is still the same text.
    expect(unsaid("Ein langer Text, der ganz geschrieben wurde und sehr viel länger ist als das, was gespeichert wird.", "Ein langer Text, der ganz geschrieben wurde und sehr viel länger ist…")).toBe("");
    expect(unsaid("Hallo Ugur, hier ist die Antwort.", "Ich habe nach 24 Schritten angehalten.")).toBeNull();
    expect(unsaid("", "Irgendwas")).toBeNull();
    expect(wordsOf("message", { text: "Fertig." })).toBe("Fertig.");
    expect(wordsOf("model_result", { step: 1 })).toBe("");
    expect(wordsOf("coder_step", { kind: "text", text: "Ich lese." })).toBe("Ich lese.");
    expect(wordsOf("coder_step", { kind: "tool_call", text: "x" })).toBe("");
    const chef = speaker();
    chef.write("Ich schaue");
    expect(chef.store("Ich schaue nach. Dann melde ich mich.")).toBe("nach. Dann melde ich mich.");
    expect(chef.lines()).toEqual(["Ich schaue nach. Dann melde ich mich."]);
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
    expect(recipientLabel("all", team)).toBe("Alle über den Assistenten");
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

describe("bubbles of somebody who stopped working", () => {
  it("takes away what it was doing and keeps what it said", () => {
    let state = enqueue({}, { id: 1, agentId: "po", kind: "speech", tone: "speech", text: "Ich schaue es mir an." });
    state = enqueue(state, { id: 2, agentId: "po", kind: "action", tone: "tool", text: "sieht sich ./ an" });
    state = advance(state, 0);
    state = advance(state, 60_000);
    state = enqueue(state, { id: 3, agentId: "po", kind: "action", tone: "tool", text: "liest README.md" });
    const now = 61_000;
    const rested = settle(state, "po", now);
    expect(rested.po?.queue).toEqual([]);
    const shown = rested.po?.shown ?? [];
    expect(shown.find((bubble) => bubble.id === 1)?.leaving).toBeUndefined();
    expect(shown.find((bubble) => bubble.id === 2)).toMatchObject({ leaving: true, leaveAt: now + BUBBLE_EXIT_MS });
    expect(advance(rested, now + BUBBLE_EXIT_MS).po?.shown.map((bubble) => bubble.id)).toEqual([1]);
    expect(settle(rested, "po", now)).toBe(rested);
    expect(settle(rested, "qa", now)).toBe(rested);
  });
});
