import { BUBBLE_CHARS, enqueue, extend, plain, type Bubble, type BubbleState } from "./bubbles";

/**
 * What somebody writes at this moment, said while it is written: sentence by sentence, each as soon as it ends, in the
 * same lines as everything else. So a text is told once. When the event that stores it arrives, nothing is told again;
 * only what was not written live (the connection came late, or broke) is added.
 */
export interface Voice {
  speaker: string;
  projectId?: string | null;
  /** The conversation it is written in. */
  threadId?: string | null;
  /** Everything written in this text, to know it again when it is stored. */
  all: string;
  /** Written but not said yet: a sentence that has not ended. */
  rest: string;
  /** The newest line of this text: further sentences join it while they fit. */
  open: { id: number; text: string } | null;
  /** Lines this text has become. */
  lines: number;
  /** When something was last written. */
  at: number;
  /** Stored, or broken off: what is written next is another text. */
  closed?: boolean;
}

/** Of a text being written this much is kept to know it again; nobody says more in bubbles. */
const KEPT_CHARS = 20_000;
/** A sentence that does not end for this long is said as far as it got. */
export const VOICE_IDLE_MS = 2_500;
/** Enough of a text to know it again. */
const PROBE_CHARS = 48;

export function newVoice(speaker: string, projectId: string | null | undefined, now: number, threadId: string | null = null): Voice {
  return { speaker, projectId, threadId, all: "", rest: "", open: null, lines: 0, at: now };
}

/** `voice` after `text` more was written. */
export function written(voice: Voice, text: string, now: number): Voice {
  return { ...voice, all: (voice.all + text).slice(0, KEPT_CHARS), rest: voice.rest + text, at: now };
}

/**
 * What of `rest` can be said now, and what waits: a sentence is said when it has ended (its mark is followed by a
 * space, or the line ends), so nothing that was said has to move to another line later. A sentence longer than a whole
 * line does not wait for its end: its finished words are said. `all`: nothing waits (the text is over).
 */
export function release(rest: string, all = false, size = BUBBLE_CHARS): { ready: string; rest: string } {
  if (all) return { ready: rest, rest: "" };
  let end = 0;
  // As in `sentences`: the number of a list is no sentence of its own.
  for (const match of rest.matchAll(/(?:[!?:;]|(?<!(?:^|\s)\d{1,3})\.)\s|\n/g)) end = match.index + match[0].length;
  if (rest.length - end > size) end = Math.max(end, rest.lastIndexOf(" ") + 1);
  return { ready: rest.slice(0, end), rest: rest.slice(end) };
}

/**
 * What of the stored text `stored` was not written live in `live`: nothing ("") when it is the same text, the end of
 * it when the live text broke off, and null when it is another text altogether, which is then said as a whole.
 */
export function unsaid(live: string, stored: string): string | null {
  const have = plain(live);
  const whole = plain(stored);
  if (!have || !whole) return null;
  if (whole.startsWith(have)) return whole.slice(have.length).trim();
  // Stored text may be cut at its end (ASIDE_CHARS), and live text may have begun in the middle.
  return whole.includes(have.slice(0, PROBE_CHARS)) || have.includes(whole.slice(0, PROBE_CHARS)) ? "" : null;
}

/** The words an event stores: an answer, text beside tool calls, text of the coder on a node. */
export function wordsOf(type: string, data: Record<string, unknown>): string {
  const stored = type === "message" || type === "model_result" || (type === "coder_step" && data.kind === "text");
  return stored && typeof data.text === "string" ? data.text : "";
}

/** The events with which somebody starts anew: what was said before does not count as said any more. */
export function beginsAnew(type: string): boolean {
  return type === "thinking" || type === "user_message";
}

/**
 * Says `pieces` (sentences, none longer than a line) as words of `voice`: each joins the newest line of this text
 * while it fits and that line still stands just over the head, otherwise it opens the next. After `max` lines the text
 * ends open; the transcript has the rest.
 */
export function speak(state: BubbleState, voice: Voice, pieces: readonly string[], line: (text: string) => Bubble, max: number, now: number, size = BUBBLE_CHARS): { state: BubbleState; voice: Voice } {
  let { open, lines } = voice;
  let next = state;
  for (const piece of pieces) {
    if (lines > max) break;
    if (open && open.text.length + 1 + piece.length <= size) {
      const text = `${open.text} ${piece}`;
      const joined = extend(next, voice.speaker, open.id, text, now);
      if (joined !== next) {
        next = joined;
        open = { ...open, text };
        continue;
      }
    }
    if (lines >= max) {
      if (open) next = extend(next, voice.speaker, open.id, `${open.text} …`, now);
      open = null;
      lines = max + 1;
      break;
    }
    const bubble = line(piece);
    next = enqueue(next, bubble);
    open = { id: bubble.id, text: piece };
    lines += 1;
  }
  return { state: next, voice: { ...voice, open, lines } };
}
