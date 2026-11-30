import type { AgentEvent } from "../../types";

/**
 * Speech bubbles over the figures, in the manner of a hotel game: what an agent says or does rises over its head, one
 * after another, and fades. Only the events decide what is shown; nothing here talks to the API.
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

export interface Bubble {
  id: number;
  /** The person it rises over: an agent, or the developer of one seat. */
  agentId: string;
  kind: BubbleKind;
  tone: BubbleTone;
  text: string;
  /** The repository it is about; null on the company level. */
  projectId?: string | null;
}

export interface ShownBubble extends Bubble {
  /** When it appeared (ms); it is gone BUBBLE_LIFE_MS later. */
  bornAt: number;
  /** Still being written: it stays and grows until the sentence is stored. */
  writing?: boolean;
  /** Stays until it is settled: an approval that waits for Ugur. */
  sticky?: boolean;
}

export interface AgentBubbles {
  shown: ShownBubble[];
  queue: Bubble[];
  /** When the last bubble appeared: the next waits STEP_MS. */
  lastAt: number;
}

export type BubbleState = Readonly<Record<string, AgentBubbles>>;

/** Must match the animation `bubble-rise` in app/globals.css. */
export const BUBBLE_LIFE_MS = 9_000;
/** One bubble after the other: a burst of tool calls becomes a sequence one can read. */
export const BUBBLE_STEP_MS = 1_100;
/** Over one head at a time; an older one leaves early when a new one comes. */
export const MAX_SHOWN = 3;
/** What waits beyond this is old news: the oldest waiting bubble is dropped. */
export const MAX_QUEUED = 4;
/** Long streams are cut: a bubble is a glimpse, the transcript has the rest. */
export const BUBBLE_CHARS = 140;
export const BUBBLE_LONG_CHARS = 420;
/** Text nobody finished (a lost connection) does not hang over a head for ever. */
export const WRITING_STALE_MS = 20_000;

/** Text without its Markdown marks, in one line: a glimpse is no place for layout. */
export function plain(value: string): string {
  return value.replace(/\*\*|`+|^#+\s/gm, "").replace(/\s+/g, " ").trim();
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

const HINT_KEYS = ["path", "file", "file_path", "query", "pattern", "url", "command", "title", "name", "branch"];

/** The one argument that says what a tool works on, e.g. the file it reads. */
export function argumentHint(args: unknown): string {
  let value: unknown = args;
  if (typeof args === "string") {
    try {
      value = JSON.parse(args);
    } catch {
      return "";
    }
  }
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  const key = HINT_KEYS.find((entry) => typeof record[entry] === "string" && record[entry]);
  return key ? cut(record[key], 48) : "";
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

type Draft = Omit<Bubble, "id" | "agentId">;

/** The bubble an event gives, or null: most events (thinking, results, usage) say nothing worth a bubble. */
export function bubbleOfEvent(type: string, data: Record<string, unknown>, length = BUBBLE_CHARS): Draft | null {
  const draft = (kind: BubbleKind, tone: BubbleTone, text: string): Draft | null => (text ? { kind, tone, text } : null);
  switch (type) {
    case "message":
    case "model_result":
      return draft("speech", "speech", cut(data.text, length));
    case "tool_call":
      return draft("action", "tool", toolLine(data.tool, data.args));
    case "coder_step":
      if (data.kind === "text") return draft("speech", "speech", cut(data.text, length));
      if (data.kind === "tool_call") return draft("action", "tool", toolLine(data.tool, data.args));
      return null;
    case "local_implementation":
      return draft("action", "tool", LOCAL_PHASE[String(data.phase)] ?? "");
    case "user_message":
      // System notes the runtime writes itself (approvals) are no order of the owner.
      return String(data.text ?? "").startsWith("[System]") ? null : draft("order", "order", cut(data.text, 90));
    case "approval_requested":
      return draft("status", "alert", cut(`Braucht deine Freigabe: ${String(data.summary ?? data.tool ?? "")}`.trim(), 90));
    case "error":
      return draft("status", "alert", cut(`Fehler: ${String(data.message ?? "unbekannt")}`, 90));
    case "budget_blocked":
      return draft("status", "alert", "Budget aufgebraucht");
    case "stopped":
      return draft("status", "alert", "gestoppt");
    default:
      return null;
  }
}

export function bubbleOf(event: AgentEvent, id: number, speaker = event.agentId, length = BUBBLE_CHARS): Bubble | null {
  if (!speaker) return null;
  const draft = bubbleOfEvent(event.type, event.data ?? {}, length);
  return draft ? { ...draft, id, agentId: speaker, projectId: event.projectId || null } : null;
}

/** Adds a bubble to its agent's queue; the same words twice in a row are said once. */
export function enqueue(state: BubbleState, bubble: Bubble): BubbleState {
  const current = state[bubble.agentId] ?? { shown: [], queue: [], lastAt: 0 };
  const last = current.queue.at(-1) ?? current.shown.at(-1);
  if (last?.text === bubble.text) return state;
  const queue = [...current.queue, bubble].slice(-MAX_QUEUED);
  return { ...state, [bubble.agentId]: { ...current, queue } };
}

/**
 * The state at `now`: bubbles past their life leave, and every agent whose last bubble is old enough says its next.
 * Returns the same object when nothing changed, so React does not draw again.
 */
export function advance(state: BubbleState, now: number): BubbleState {
  let changed = false;
  const next: Record<string, AgentBubbles> = {};
  for (const [agentId, entry] of Object.entries(state)) {
    let { shown, queue, lastAt } = entry;
    const alive = shown.filter((bubble) => now - bubble.bornAt < BUBBLE_LIFE_MS);
    if (alive.length !== shown.length) shown = alive;
    const [first, ...rest] = queue;
    if (first && now - lastAt >= BUBBLE_STEP_MS) {
      shown = [...shown, { ...first, bornAt: now }].slice(-MAX_SHOWN);
      queue = rest;
      lastAt = now;
    }
    if (shown !== entry.shown || queue !== entry.queue) changed = true;
    if (shown.length || queue.length) next[agentId] = shown === entry.shown && queue === entry.queue ? entry : { shown, queue, lastAt };
    else changed = true;
  }
  return changed ? next : state;
}

/** Text being written, by person. */
export type Writing = Readonly<Record<string, { text: string; at: number; projectId?: string | null }>>;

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
  long?: boolean;
}

/** Whether a bubble of this person and kind is shown. */
export function passes(filter: BubbleFilter, person: string, kind: BubbleKind, selected: string | null): boolean {
  if (!filter.kinds.includes(kind) || filter.muted.includes(person) || filter.muted.includes(person.split("@")[0] ?? person)) return false;
  if (selected === null) return !filter.silent;
  return !filter.onlySelected || selected === person;
}

/** What is shown over whom, with the filter applied again; the text being written comes last. */
export function bubblesByPerson(state: BubbleState, filter: BubbleFilter, selected: string | null, writing: Writing = {}): Record<string, ShownBubble[]> {
  const result: Record<string, ShownBubble[]> = {};
  for (const [person, { shown }] of Object.entries(state)) {
    const visible = shown.filter((bubble) => passes(filter, person, bubble.kind, selected));
    if (visible.length) result[person] = visible;
  }
  if (filter.writing === false) return result;
  for (const [person, { text, at, projectId }] of Object.entries(writing)) {
    if (!text.trim() || !passes(filter, person, "speech", selected)) continue;
    const live: ShownBubble = { id: -1, agentId: person, kind: "speech", tone: "speech", text: tail(text, filter.long ? BUBBLE_LONG_CHARS : BUBBLE_CHARS), bornAt: at, writing: true, projectId };
    result[person] = [...(result[person] ?? []).slice(1 - MAX_SHOWN), live];
  }
  return result;
}

/** Whoever waits for an approval says so until it is decided; with everybody silent, too, as nothing goes on without it. */
export function withAsks(bubbles: Readonly<Record<string, readonly ShownBubble[]>>, asks: Readonly<Record<string, readonly { id: string; summary: string | null; action: string; projectId?: string | null }[]>>): Record<string, readonly ShownBubble[]> {
  const result: Record<string, readonly ShownBubble[]> = { ...bubbles };
  for (const [person, [first]] of Object.entries(asks)) {
    if (!first) continue;
    const ask: ShownBubble = { id: -2, agentId: person, kind: "status", tone: "alert", text: cut(`Wartet auf deine Freigabe: ${first.summary ?? first.action}`, 120), bornAt: 0, sticky: true, projectId: first.projectId };
    // The event of the request said the same: once is enough.
    result[person] = [...(result[person] ?? []).filter((bubble) => bubble.kind !== "status"), ask].slice(-MAX_SHOWN);
  }
  return result;
}
