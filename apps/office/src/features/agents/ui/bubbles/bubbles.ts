import type { AgentEvent } from "../../types";

/**
 * Speech bubbles over the figures, in the manner of a hotel game: what an agent says or does appears over its head as
 * one slim line, one after another in a steady beat. A line stays where it appeared for a while and then moves up row
 * by row, pushed by the next one or by itself, until it leaves at the top. Only the events decide what is shown;
 * nothing here talks to the API.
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
  /** Already read while it was written: it appears at once, without the beat. */
  settled?: boolean;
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
  /** Still being written: it stays and grows until the sentence is stored. */
  writing?: boolean;
  /** Stays until it is settled: an approval that waits for Ugur. */
  sticky?: boolean;
}

export interface AgentBubbles {
  shown: ShownBubble[];
  queue: Bubble[];
  /** When the last bubble appeared: the next waits for the beat. */
  lastAt: number;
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
/** The beat: one bubble after the other, so a long text becomes a sequence one can read. */
export const BUBBLE_STEP_MS = 2_200;
/** With much waiting the beat is faster, so the bubbles do not fall behind what happens. */
export const BUBBLE_FAST_STEP_MS = 1_000;
/** The rows over one head, enough to reach the top of a large window; whatever moves beyond the last leaves. */
export const MAX_SHOWN = 28;
/** Of a text being written, or just written, this many lines stand over the head at once. */
export const WRITTEN_SHOWN = 6;
/** What waits beyond this is old news: the oldest waiting bubble is dropped. */
export const MAX_QUEUED = 14;
/** One bubble is a line, two at most (the width is in SpeechBubbles.tsx): longer text is said in several. */
export const BUBBLE_CHARS = 170;
/** How many bubbles one text becomes at most; the transcript has the rest. */
export const BUBBLE_PARTS = 6;
export const BUBBLE_LONG_PARTS = 14;
/** Text nobody finished (a lost connection) does not hang over a head for ever. */
export const WRITING_STALE_MS = 20_000;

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

/**
 * A text as the bubbles it is said in: lines and sentences stay together where they fit, and no bubble is longer than
 * `size`. Beyond `max` bubbles the last one ends in an ellipsis.
 */
export function split(value: unknown, max = BUBBLE_PARTS, size = BUBBLE_CHARS): string[] {
  if (typeof value !== "string") return [];
  const sentences = value
    .split(/\n+/)
    .map(plain)
    .filter(Boolean)
    .flatMap((line) => line.split(/(?<=[.!?:;])\s+/))
    .flatMap((sentence) => words(sentence, size));
  const parts: string[] = [];
  for (const sentence of sentences) {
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
  const hint = argumentHint(args);
  const name = cut(tool, 40) || "Werkzeug";
  return hint ? `${name} · ${hint}` : name;
}

const LOCAL_PHASE: Record<string, string> = {
  started: "fängt lokal an",
  committed: "Commit ist fertig",
  discarded: "verwirft die Änderung",
  lost: "Verbindung zum Rechner verloren",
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
  const step = STEP_LABEL[String(data.step)];
  return [{ kind: "speech", tone: "speech", text: step ? `Du bist dran: ${step}.` : "Du bist dran.", to: data.to }];
}

/** Over whose head a handover is said: whoever hands over; an order of the owner over whoever gets it. */
export function handoffSpeaker(data: Record<string, unknown>): string | null {
  const speaker = data.from === OWNER || typeof data.from !== "string" ? data.to : data.from;
  return typeof speaker === "string" ? speaker : null;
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
      return one("status", "alert", cut(`Braucht deine Freigabe: ${String(data.summary ?? data.tool ?? "")}`.trim()));
    case "error":
      return one("status", "alert", cut(`Fehler: ${String(data.message ?? "unbekannt")}`));
    case "budget_blocked":
      return one("status", "alert", "Budget aufgebraucht");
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
  return bubblesOfEvent(event.type, event.data ?? {}, parts).map((draft) => ({ ...draft, id: nextId(), agentId: speaker, projectId: event.projectId || null }));
}

/** Adds a bubble to its agent's queue; the same words twice in a row are said once. */
export function enqueue(state: BubbleState, bubble: Bubble): BubbleState {
  const current: AgentBubbles = state[bubble.agentId] ?? { shown: [], queue: [], lastAt: 0, movedAt: 0 };
  const last = current.queue.at(-1) ?? current.shown.at(-1);
  if (last?.text === bubble.text) return state;
  const queue = [...current.queue, bubble].slice(-MAX_QUEUED);
  return { ...state, [bubble.agentId]: { ...current, queue } };
}

const stays = (bubble: ShownBubble, now: number) => bubble.leaveAt === undefined || now < bubble.leaveAt;

/** Everything moves up a row; what moves beyond the last row is on its way out. */
function rise(shown: readonly ShownBubble[], now: number): ShownBubble[] {
  return shown.map((bubble) => {
    const row = (bubble.row ?? 0) + 1;
    return row >= MAX_SHOWN && !bubble.leaving ? { ...bubble, row, leaving: true, leaveAt: now + BUBBLE_EXIT_MS } : { ...bubble, row };
  });
}

/** `bubble` appears just over the head and pushes everything else up a row. */
function show(shown: readonly ShownBubble[], bubble: Bubble, now: number): ShownBubble[] {
  return [...rise(shown, now), { ...bubble, bornAt: now, row: 0 }];
}

/**
 * The state at `now`: every agent whose last bubble is old enough says its next, which pushes the others up; with
 * nothing new the rows move up by themselves, first after a while and then in a beat, and what is past the top leaves.
 * Returns the same object when nothing changed, so React does not draw again.
 */
export function advance(state: BubbleState, now: number): BubbleState {
  let changed = false;
  const next: Record<string, AgentBubbles> = {};
  for (const [agentId, entry] of Object.entries(state)) {
    let { shown, queue, lastAt } = entry;
    let movedAt = entry.movedAt ?? 0;
    if (!shown.every((bubble) => stays(bubble, now))) shown = shown.filter((bubble) => stays(bubble, now));
    // What was read while it was written is there at once; everything else keeps the beat.
    while (queue[0]?.settled) {
      shown = show(shown, queue[0], now);
      queue = queue.slice(1);
      lastAt = movedAt = now;
    }
    const [first, ...rest] = queue;
    if (first && now - lastAt >= (queue.length > 3 ? BUBBLE_FAST_STEP_MS : BUBBLE_STEP_MS)) {
      shown = show(shown, first, now);
      queue = rest;
      lastAt = movedAt = now;
    } else if (!first && shown.length && now - movedAt >= (shown.at(-1)?.row ? BUBBLE_RISE_MS : BUBBLE_HOLD_MS)) {
      shown = rise(shown, now);
      movedAt = now;
    }
    if (shown !== entry.shown || queue !== entry.queue) changed = true;
    if (shown.length || queue.length) next[agentId] = shown === entry.shown && queue === entry.queue ? entry : { shown, queue, lastAt, movedAt };
    else changed = true;
  }
  return changed ? next : state;
}

/** Text being written, by person. */
export type Writing = Readonly<Record<string, { text: string; at: number; projectId?: string | null }>>;

/** Bubbles of a text being written count down from here, so each keeps its place while the text grows. */
const WRITING_ID = -10;

/** The events after which what was being written is stored, or was never to be. */
export function endsWriting(type: string, data: Record<string, unknown>): boolean {
  if (type === "coder_step") return data.kind === "text" || data.kind === "tool_call";
  return type === "message" || type === "model_result" || type === "tool_call" || type === "thinking" || type === "error" || type === "stopped";
}

export interface BubbleFilter {
  kinds: readonly BubbleKind[];
  /** People whose bubbles are not shown; an agent's id mutes it at every seat. */
  muted: readonly string[];
  /** Only the person selected in the office, when one is. */
  onlySelected: boolean;
  /** Without a selection nobody speaks. */
  silent?: boolean;
  /** Text while it is written. */
  writing?: boolean;
  /** A long text in more bubbles, instead of ending early. */
  long?: boolean;
}

/** Whether a bubble of this person and kind is shown. */
export function passes(filter: BubbleFilter, person: string, kind: BubbleKind, selected: string | null): boolean {
  if (!filter.kinds.includes(kind) || filter.muted.includes(person) || filter.muted.includes(person.split("@")[0] ?? person)) return false;
  if (selected === null) return !filter.silent;
  return !filter.onlySelected || selected === person;
}

/** What is shown over whom, with the filter applied again; the text being written comes last, in bubbles like any other. */
export function bubblesByPerson(state: BubbleState, filter: BubbleFilter, selected: string | null, writing: Writing = {}): Record<string, ShownBubble[]> {
  const result: Record<string, ShownBubble[]> = {};
  for (const [person, { shown }] of Object.entries(state)) {
    const visible = shown.filter((bubble) => passes(filter, person, bubble.kind, selected));
    if (visible.length) result[person] = visible;
  }
  if (filter.writing === false) return result;
  for (const [person, { text, at, projectId }] of Object.entries(writing)) {
    if (!text.trim() || !passes(filter, person, "speech", selected)) continue;
    const parts = split(text, Number.POSITIVE_INFINITY);
    const live = parts.map((part, index): ShownBubble => ({ id: WRITING_ID - index, agentId: person, kind: "speech", tone: "speech", text: part, bornAt: at, writing: index === parts.length - 1, projectId }));
    result[person] = [...(result[person] ?? []), ...live.slice(-WRITTEN_SHOWN)];
  }
  return result;
}

/** Whoever waits for an approval says so until it is decided; with everybody silent, too, as nothing goes on without it. */
export function withAsks(bubbles: Readonly<Record<string, readonly ShownBubble[]>>, asks: Readonly<Record<string, readonly { id: string; summary: string | null; action: string; projectId?: string | null }[]>>): Record<string, readonly ShownBubble[]> {
  const result: Record<string, readonly ShownBubble[]> = { ...bubbles };
  for (const [person, [first]] of Object.entries(asks)) {
    if (!first) continue;
    const ask: ShownBubble = { id: -2, agentId: person, kind: "status", tone: "alert", text: cut(`Wartet auf deine Freigabe: ${first.summary ?? first.action}`), bornAt: 0, sticky: true, to: OWNER, projectId: first.projectId };
    // The event of the request said the same: once is enough.
    result[person] = [...(result[person] ?? []).filter((bubble) => bubble.kind !== "status"), ask].slice(-MAX_SHOWN);
  }
  return result;
}
