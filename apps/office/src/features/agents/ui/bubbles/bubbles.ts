import type { AgentEvent } from "../../types";
import { actionLine } from "./actions";

/**
 * Speech bubbles over the figures, in the manner of a hotel game: what an agent says or does appears over its head as
 * a wide line, one after another. Each is written out letter by letter (the view does that) and the next waits until
 * it is written and read. A line stays where it appeared for a while and then moves up row by row, pushed by the next
 * one or by itself, until it leaves at the top. Only the events decide what is shown; nothing here talks to the API.
 */
export const BUBBLE_KINDS = ["speech", "action", "order", "status"] as const;
export type BubbleKind = (typeof BUBBLE_KINDS)[number];

export const BUBBLE_KIND_LABEL: Record<BubbleKind, string> = {
  speech: "Was sie sagen",
  action: "Was sie tun",
  order: "Deine Aufträge",
  status: "Freigaben und Fehler",
};

/** How a bubble looks: plain speech, a tool at work, a message from the owner, something that needs attention. */
export type BubbleTone = "speech" | "tool" | "order" | "alert";

/**
 * Where a click on a bubble leads: the approvals for an approval, the history of the person for what they did or an
 * error, and the conversation for what was said in it.
 */
export type BubbleGoal = "approvals" | "log" | "thread";

/** Ugur as the one spoken to. */
export const OWNER = "owner";

export interface Bubble {
  id: number;
  /** The person it rises over: an agent, or the developer of one seat. */
  agentId: string;
  kind: BubbleKind;
  tone: BubbleTone;
  text: string;
  /** The repository it is about; null on the company level. */
  projectId?: string | null;
  /** Whom it is said to: a person, an agent, or OWNER. */
  to?: string | null;
  /** The conversation it was said in. */
  threadId?: string | null;
  /** Where a click leads; missing: see `goalOf`. */
  goal?: BubbleGoal;
}

/** Where a click on `bubble` leads: words go to their conversation when it is known, everything else to the history. */
export function goalOf(bubble: Pick<Bubble, "kind" | "goal" | "threadId">): BubbleGoal {
  if (bubble.goal) return bubble.goal;
  return (bubble.kind === "speech" || bubble.kind === "order") && bubble.threadId ? "thread" : "log";
}

export interface ShownBubble extends Bubble {
  /** When it appeared (ms). */
  bornAt: number;
  /** How many rows it has moved up since; missing: it stays just over the head (being written, or waiting). */
  row?: number;
  /** When it is gone (ms), once it is on its way out. */
  leaveAt?: number;
  /** On its way out at the top, for BUBBLE_EXIT_MS. */
  leaving?: boolean;
  /** Much is waiting behind it: it is written faster. */
  quick?: boolean;
  /** Stays until it is settled: an approval that waits for Ugur. It is there at once, not written out. */
  sticky?: boolean;
}

export interface AgentBubbles {
  shown: ShownBubble[];
  queue: Bubble[];
  /** When the newest line is written out: the next waits for that, and a pause to read. */
  writtenAt: number;
  /** When the rows last moved up. */
  movedAt?: number;
}

export type BubbleState = Readonly<Record<string, AgentBubbles>>;

/** How long the newest line stays just over the head before it starts to move up by itself. */
export const BUBBLE_HOLD_MS = 8_000;
/** The beat of moving up with nothing new: one row at a time. */
export const BUBBLE_RISE_MS = 3_000;
/** Must match the animation `bubble-out` in app/globals.css. */
export const BUBBLE_EXIT_MS = 900;
/** Letters per second a line is written at: the view writes it, the beat waits for it. */
export const BUBBLE_CPS = 80;
/** After a line is written, before the next one comes: time to read its end. */
export const BUBBLE_PAUSE_MS = 900;
/** With much waiting lines are written faster, so the bubbles do not fall behind what happens. */
export const BUBBLE_QUICK_CPS = 200;
export const BUBBLE_QUICK_PAUSE_MS = 300;
/** More waiting than this is much. */
const QUICK_FROM = 3;
/** The rows over one head, enough to reach the top of a large window; whatever moves beyond the last leaves. */
export const MAX_SHOWN = 28;
/** Compact: the lines over one head, the newest at the bottom; older ones leave instead of rising to the top. */
export const COMPACT_ROWS = 3;
/** Compact: a text becomes this many lines at most. */
export const COMPACT_PARTS = 2;
/** What waits beyond this is old news: the oldest waiting bubble is dropped. */
export const MAX_QUEUED = 14;
/** One bubble is four lines at most (the width is in SpeechBubbles.tsx): longer text is said in several. */
export const BUBBLE_CHARS = 300;
/** How many bubbles one text becomes at most; the transcript has the rest. */
export const BUBBLE_PARTS = 6;
export const BUBBLE_LONG_PARTS = 14;

/** How long writing `letters` takes. */
export function writeMs(letters: number, quick = false): number {
  return (Math.max(0, letters) / (quick ? BUBBLE_QUICK_CPS : BUBBLE_CPS)) * 1_000;
}

/** Text without its Markdown marks, in one line: a glimpse is no place for layout. */
export function plain(value: string): string {
  return value.replace(/\*\*|`+|^#+\s|^\s*[-*]\s+/gm, "").replace(/\s+/g, " ").trim();
}

/** One line of at most `length` characters, cut at a word where one is near. */
export function cut(value: unknown, length = BUBBLE_CHARS): string {
  const text = typeof value === "string" ? plain(value) : "";
  if (text.length <= length) return text;
  const head = text.slice(0, length - 1);
  const space = head.lastIndexOf(" ");
  return `${space > length * 0.6 ? head.slice(0, space) : head}…`;
}

/** The end of a text that is still growing: what is being said now, not how it began. */
export function tail(value: string, length = BUBBLE_CHARS): string {
  const text = plain(value);
  if (text.length <= length) return text;
  const end = text.slice(text.length - length + 1);
  const space = end.indexOf(" ");
  return `…${space >= 0 && space < length * 0.4 ? end.slice(space + 1) : end}`;
}

/** Pieces of at most `size` characters, broken at a word. */
function words(text: string, size: number): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > size) {
    const space = rest.lastIndexOf(" ", size);
    const at = space > size * 0.5 ? space : size;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

/** Where one sentence ends and the next begins. The number of a list ("2.") is no sentence: it stays with its point. */
const SENTENCE_END = /(?<=[!?:;]|(?<!(?:^|\s)\d{1,3})\.)\s+/;

/** A text as its sentences, each line by itself; one longer than `size` is broken at words. */
export function sentences(value: unknown, size = BUBBLE_CHARS): string[] {
  if (typeof value !== "string") return [];
  return value
    .split(/\n+/)
    .map(plain)
    .filter(Boolean)
    .flatMap((line) => line.split(SENTENCE_END))
    .flatMap((sentence) => words(sentence, size));
}

/**
 * A text as the bubbles it is said in: lines and sentences stay together where they fit, and no bubble is longer than
 * `size`. Beyond `max` bubbles the last one ends in an ellipsis.
 */
export function split(value: unknown, max = BUBBLE_PARTS, size = BUBBLE_CHARS): string[] {
  const parts: string[] = [];
  for (const sentence of sentences(value, size)) {
    const last = parts.at(-1);
    if (last !== undefined && last.length + 1 + sentence.length <= size) parts[parts.length - 1] = `${last} ${sentence}`;
    else parts.push(sentence);
  }
  if (parts.length <= max) return parts;
  const kept = parts.slice(0, max);
  kept[max - 1] = `${cut(kept[max - 1], size - 2)} …`;
  return kept;
}

const HINT_KEYS = ["path", "file", "file_path", "query", "pattern", "url", "command", "title", "name", "branch"];

function record(args: unknown): Record<string, unknown> | null {
  let value: unknown = args;
  if (typeof args === "string") {
    try {
      value = JSON.parse(args);
    } catch {
      return null;
    }
  }
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

/** The one argument that says what a tool works on, e.g. the file it reads. */
export function argumentHint(args: unknown): string {
  const value = record(args);
  if (!value) return "";
  const key = HINT_KEYS.find((entry) => typeof value[entry] === "string" && value[entry]);
  return key ? cut(value[key], 48) : "";
}

function toolLine(tool: unknown, args: unknown): string {
  return actionLine(tool, args, argumentHint(args));
}

export const LOCAL_PHASE: Record<string, string> = {
  started: "fängt lokal an",
  committed: "hat committet",
  discarded: "verwirft die Änderung",
  lost: "hat die Verbindung zum Rechner verloren",
};

/** What Ugur wrote, without the note the office adds for the agent about who else got it (actions.ts: forTeam, forGroup). */
export function ownWords(text: string): string {
  return text.replace(/\n\n\((?:An das ganze Team gerichtet|Ging auch an:)[^]*\)\s*$/, "");
}

/** The step of a workflow somebody is handed, in a word. */
const STEP_LABEL: Record<string, string> = { intake: "Eingang", plan: "Planung", implement: "Umsetzung", qa: "QA", goal: "Ziel", review: "Rückblick" };

type Draft = Omit<Bubble, "id" | "agentId">;

/** What the owner is asked (tool `ask_owner`): the questions themselves, not the name of the tool. */
function questions(args: unknown): string[] {
  const list = record(args)?.questions;
  if (!Array.isArray(list)) return [];
  return list.map((entry) => cut(record(entry)?.question, 2 * BUBBLE_CHARS)).filter(Boolean);
}

/** One agent hands work to the next, or the owner hands it to one; `handoffSpeaker` says over whom it is said. */
function handoff(data: Record<string, unknown>): Draft[] {
  if (data.phase === "failed" || typeof data.to !== "string") return [];
  if (data.from === OWNER) return [{ kind: "order", tone: "order", text: "Übernimm das bitte." }];
  if (typeof data.from !== "string" || data.from === data.to) return [];
  // Work one agent hands on to another from a conversation (orchestration plan O2): said with what it is.
  if (data.phase === "delegation" && typeof data.brief === "string" && data.brief) return [{ kind: "speech", tone: "speech", text: `Übernimm bitte: ${data.brief}`, to: data.to }];
  const step = STEP_LABEL[String(data.step)];
  return [{ kind: "speech", tone: "speech", text: step ? `Du bist dran: ${step}.` : "Du bist dran.", to: data.to }];
}

/** Over whose head a handover is said: whoever hands over; an order of the owner over whoever gets it. */
export function handoffSpeaker(data: Record<string, unknown>): string | null {
  const speaker = data.from === OWNER || typeof data.from !== "string" ? data.to : data.from;
  return typeof speaker === "string" ? speaker : null;
}

/** A run that waits for busy models, with the time it goes on where the API named it. */
export function busyLine(message: unknown): string {
  const minutes = /frühestens wieder in (\d+) min/.exec(String(message ?? ""))?.[1];
  return minutes ? `wartet auf ein freies Modell (ca. ${minutes} min)` : "wartet auf ein freies Modell";
}

/** The bubbles an event gives: most events (thinking, results, usage) say nothing, a long text says several. */
export function bubblesOfEvent(type: string, data: Record<string, unknown>, parts = BUBBLE_PARTS): Draft[] {
  const one = (kind: BubbleKind, tone: BubbleTone, text: string): Draft[] => (text ? [{ kind, tone, text }] : []);
  const said = (text: unknown, kind: BubbleKind = "speech", tone: BubbleTone = "speech", max = parts): Draft[] => split(text, max).map((part) => ({ kind, tone, text: part }));
  const tool = (name: unknown, args: unknown): Draft[] => {
    if (name !== "ask_owner") return one("action", "tool", toolLine(name, args));
    return questions(args).flatMap((question) => split(question, 2).map((text): Draft => ({ kind: "speech", tone: "speech", text, to: OWNER })));
  };
  switch (type) {
    case "message":
    case "model_result":
      return said(data.text);
    case "tool_call":
      return tool(data.tool, data.args);
    case "coder_step":
      if (data.kind === "text") return said(data.text);
      if (data.kind === "tool_call") return tool(data.tool, data.args);
      return [];
    case "agent_handoff":
      return handoff(data);
    case "local_implementation":
      return one("action", "tool", LOCAL_PHASE[String(data.phase)] ?? "");
    case "user_message":
      // System notes the runtime writes itself (approvals) are no order of the owner.
      return String(data.text ?? "").startsWith("[System]") ? [] : said(ownWords(String(data.text ?? "")), "order", "order", 3);
    case "approval_requested":
      return [{ kind: "status", tone: "alert", goal: "approvals", text: cut(`Braucht deine Freigabe: ${String(data.summary ?? data.tool ?? "")}`.trim()) }];
    case "error":
      return one("status", "alert", cut(`Fehler: ${String(data.message ?? "unbekannt")}`));
    case "budget_blocked":
      return one("status", "alert", "Budget aufgebraucht");
    case "models_busy":
      // No error: the step waits for a free model and goes on by itself (apps/api, models/port.ts).
      return one("status", "tool", busyLine(data.message));
    case "stopped":
      return one("status", "alert", "gestoppt");
    default:
      return [];
  }
}

/** The first bubble of an event, or null. */
export function bubbleOfEvent(type: string, data: Record<string, unknown>): Draft | null {
  return bubblesOfEvent(type, data)[0] ?? null;
}

/** The bubbles of a live event over `speaker`, numbered by `nextId`. */
export function bubblesOf(event: AgentEvent, nextId: () => number, speaker = event.agentId, parts = BUBBLE_PARTS): Bubble[] {
  if (!speaker) return [];
  return bubblesOfEvent(event.type, event.data ?? {}, parts).map((draft) => ({ ...draft, id: nextId(), agentId: speaker, projectId: event.projectId || null, threadId: event.threadId ?? null }));
}

/** Adds a bubble to its agent's queue; the same words twice in a row are said once. */
export function enqueue(state: BubbleState, bubble: Bubble): BubbleState {
  const current: AgentBubbles = state[bubble.agentId] ?? { shown: [], queue: [], writtenAt: 0, movedAt: 0 };
  const last = current.queue.at(-1) ?? current.shown.at(-1);
  if (last?.text === bubble.text) return state;
  const queue = [...current.queue, bubble].slice(-MAX_QUEUED);
  return { ...state, [bubble.agentId]: { ...current, queue } };
}

const stays = (bubble: ShownBubble, now: number) => bubble.leaveAt === undefined || now < bubble.leaveAt;

/**
 * `person` stopped working: what it was doing ("liest index.html") is said in the present and no longer true, so those
 * lines leave now instead of rising for a minute over somebody resting in the lounge. Its words stay. The same state
 * comes back when there is nothing to take away.
 */
export function settle(state: BubbleState, person: string, now: number): BubbleState {
  const entry = state[person];
  if (!entry) return state;
  const doing = (bubble: Bubble) => bubble.kind === "action";
  const going = entry.shown.some((bubble) => doing(bubble) && !bubble.leaving);
  if (!going && !entry.queue.some(doing)) return state;
  const shown = going ? entry.shown.map((bubble) => (doing(bubble) && !bubble.leaving ? { ...bubble, leaving: true, leaveAt: now + BUBBLE_EXIT_MS } : bubble)) : entry.shown;
  return { ...state, [person]: { ...entry, shown, queue: entry.queue.filter((bubble) => !doing(bubble)) } };
}

/** Everything moves up a row; what moves beyond the last row is on its way out. */
function rise(shown: readonly ShownBubble[], now: number): ShownBubble[] {
  return shown.map((bubble) => {
    const row = (bubble.row ?? 0) + 1;
    return row >= MAX_SHOWN && !bubble.leaving ? { ...bubble, row, leaving: true, leaveAt: now + BUBBLE_EXIT_MS } : { ...bubble, row };
  });
}

/** `bubble` appears just over the head and pushes everything else up a row. */
function show(shown: readonly ShownBubble[], bubble: Bubble, now: number, quick: boolean): ShownBubble[] {
  return [...rise(shown, now), { ...bubble, bornAt: now, row: 0, ...(quick ? { quick } : {}) }];
}

/**
 * The state at `now`: every agent whose newest line is written and read says its next, which pushes the others up;
 * with nothing new the rows move up by themselves, first after a while and then in a beat, and what is past the top
 * leaves. Returns the same object when nothing changed, so React does not draw again.
 */
export function advance(state: BubbleState, now: number): BubbleState {
  let changed = false;
  const next: Record<string, AgentBubbles> = {};
  for (const [agentId, entry] of Object.entries(state)) {
    let { shown, queue, writtenAt } = entry;
    let movedAt = entry.movedAt ?? 0;
    if (!shown.every((bubble) => stays(bubble, now))) shown = shown.filter((bubble) => stays(bubble, now));
    const [first, ...rest] = queue;
    // What Ugur wrote himself he knows: it does not hold up the answer.
    const quick = queue.length > QUICK_FROM || first?.tone === "order";
    if (first && now >= writtenAt + (shown.length ? (quick ? BUBBLE_QUICK_PAUSE_MS : BUBBLE_PAUSE_MS) : 0)) {
      shown = show(shown, first, now, quick);
      queue = rest;
      movedAt = now;
      writtenAt = now + writeMs(first.text.length, quick);
    } else if (!first && shown.length && now - Math.max(movedAt, writtenAt) >= (shown.at(-1)?.row ? BUBBLE_RISE_MS : BUBBLE_HOLD_MS)) {
      shown = rise(shown, now);
      movedAt = now;
    }
    if (shown !== entry.shown || queue !== entry.queue) changed = true;
    if (shown.length || queue.length) next[agentId] = shown === entry.shown && queue === entry.queue ? entry : { shown, queue, writtenAt, movedAt };
    else changed = true;
  }
  return changed ? next : state;
}

/**
 * The line `id` of `speaker` says more: `text` are its words from now on. That works while it waits, or while it is
 * the newest and still stands just over the head; the same state comes back once it has moved on.
 */
export function extend(state: BubbleState, speaker: string, id: number, text: string, now: number): BubbleState {
  const entry = state[speaker];
  if (!entry) return state;
  if (entry.queue.some((bubble) => bubble.id === id)) return { ...state, [speaker]: { ...entry, queue: entry.queue.map((bubble) => (bubble.id === id ? { ...bubble, text } : bubble)) } };
  const last = entry.shown.at(-1);
  if (!last || last.id !== id || last.row || last.leaving) return state;
  const writtenAt = Math.max(entry.writtenAt, now) + writeMs(text.length - last.text.length, last.quick);
  return { ...state, [speaker]: { ...entry, shown: [...entry.shown.slice(0, -1), { ...last, text }], writtenAt } };
}

/**
 * The events after which the text that was being written is stored, or was never to be. A step without text of its own
 * (`model_result` of an answer) ends nothing: its text is the answer, stored by the `message` right after.
 */
export function endsWriting(type: string, data: Record<string, unknown>): boolean {
  if (type === "coder_step") return data.kind === "text" || data.kind === "tool_call";
  if (type === "model_result") return typeof data.text === "string" && data.text.trim() !== "";
  return type === "message" || type === "tool_call" || type === "thinking" || type === "error" || type === "stopped";
}

export interface BubbleFilter {
  kinds: readonly BubbleKind[];
  /** People whose bubbles are not shown; an agent's id mutes it at every seat. */
  muted: readonly string[];
  /** Only the person selected in the office, when one is. */
  onlySelected: boolean;
  /** Without a selection nobody speaks. */
  silent?: boolean;
  /** Text is said while it is written, sentence by sentence; off: once it is stored. */
  writing?: boolean;
  /** A long text in more bubbles, instead of ending early. */
  long?: boolean;
  /** Only the newest few lines over a head, short, instead of a chat that rises to the top. */
  compact?: boolean;
}

/** How many bubbles one text becomes under `filter`. */
export function partsOf(filter: BubbleFilter | null): number {
  if (filter?.compact) return COMPACT_PARTS;
  return filter?.long ? BUBBLE_LONG_PARTS : BUBBLE_PARTS;
}

/** Whether a bubble of this person and kind is shown. */
export function passes(filter: BubbleFilter, person: string, kind: BubbleKind, selected: string | null): boolean {
  if (!filter.kinds.includes(kind) || filter.muted.includes(person) || filter.muted.includes(person.split("@")[0] ?? person)) return false;
  if (selected === null) return !filter.silent;
  return !filter.onlySelected || selected === person;
}

/** What is shown over whom, with the filter applied again. */
export function bubblesByPerson(state: BubbleState, filter: BubbleFilter, selected: string | null): Record<string, ShownBubble[]> {
  const result: Record<string, ShownBubble[]> = {};
  for (const [person, { shown }] of Object.entries(state)) {
    const passing = shown.filter((bubble) => passes(filter, person, bubble.kind, selected));
    // Compact: the newest few only, one under the other; older ones are gone instead of rising over the others.
    const visible = filter.compact ? passing.filter((bubble) => !bubble.leaving).slice(-COMPACT_ROWS) : passing;
    if (visible.length) result[person] = visible;
  }
  return result;
}

/** Whoever waits for an approval says so until it is decided; with everybody silent, too, as nothing goes on without it. */
export function withAsks(bubbles: Readonly<Record<string, readonly ShownBubble[]>>, asks: Readonly<Record<string, readonly { id: string; summary: string | null; action: string; projectId?: string | null }[]>>, compact = false): Record<string, readonly ShownBubble[]> {
  const result: Record<string, readonly ShownBubble[]> = { ...bubbles };
  for (const [person, [first]] of Object.entries(asks)) {
    if (!first) continue;
    const ask: ShownBubble = { id: -2, agentId: person, kind: "status", tone: "alert", text: cut(`Wartet auf deine Freigabe: ${first.summary ?? first.action}`), bornAt: 0, sticky: true, to: OWNER, projectId: first.projectId, goal: "approvals" };
    // The event of the request said the same: once is enough.
    result[person] = [...(result[person] ?? []).filter((bubble) => bubble.kind !== "status"), ask].slice(-(compact ? COMPACT_ROWS : MAX_SHOWN));
  }
  return result;
}
