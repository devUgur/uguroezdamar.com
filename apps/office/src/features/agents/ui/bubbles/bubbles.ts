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
  agentId: string;
  kind: BubbleKind;
  tone: BubbleTone;
  text: string;
}

export interface ShownBubble extends Bubble {
  /** When it appeared (ms); it is gone BUBBLE_LIFE_MS later. */
  bornAt: number;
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

/** One line of at most `length` characters, cut at a word where one is near. */
export function cut(value: unknown, length = BUBBLE_CHARS): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (text.length <= length) return text;
  const head = text.slice(0, length - 1);
  const space = head.lastIndexOf(" ");
  return `${space > length * 0.6 ? head.slice(0, space) : head}…`;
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
export function bubbleOfEvent(type: string, data: Record<string, unknown>): Draft | null {
  const draft = (kind: BubbleKind, tone: BubbleTone, text: string): Draft | null => (text ? { kind, tone, text } : null);
  switch (type) {
    case "message":
    case "model_result":
      return draft("speech", "speech", cut(data.text));
    case "tool_call":
      return draft("action", "tool", toolLine(data.tool, data.args));
    case "coder_step":
      if (data.kind === "text") return draft("speech", "speech", cut(data.text));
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

export function bubbleOf(event: AgentEvent, id: number): Bubble | null {
  if (!event.agentId) return null;
  const draft = bubbleOfEvent(event.type, event.data ?? {});
  return draft ? { ...draft, id, agentId: event.agentId } : null;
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

export interface BubbleFilter {
  kinds: readonly BubbleKind[];
  /** Agents whose bubbles are not shown. */
  muted: readonly string[];
  /** Only the agent selected in the office, when one is. */
  onlySelected: boolean;
}

/** Whether a bubble of this agent and kind is shown; `selectedAgent` is the agent behind the selection. */
export function passes(filter: BubbleFilter, agentId: string, kind: BubbleKind, selectedAgent: string | null): boolean {
  if (!filter.kinds.includes(kind) || filter.muted.includes(agentId)) return false;
  return !filter.onlySelected || selectedAgent === null || selectedAgent === agentId;
}

/**
 * What is shown over whom: bubbles by the person in the office (the developer speaks from the seat that works), with
 * the filter applied again. An agent whose bubbles are all filtered out is left out.
 */
export function bubblesByPerson(state: BubbleState, filter: BubbleFilter, selectedAgent: string | null, personOf: (agentId: string) => string): Record<string, ShownBubble[]> {
  const result: Record<string, ShownBubble[]> = {};
  for (const [agentId, { shown }] of Object.entries(state)) {
    const visible = shown.filter((bubble) => passes(filter, agentId, bubble.kind, selectedAgent));
    if (visible.length) result[personOf(agentId)] = visible;
  }
  return result;
}
