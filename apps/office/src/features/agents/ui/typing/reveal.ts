/**
 * Text that is written out instead of popping in. What a model writes reaches the browser in bursts (the API sends it
 * once a second, runtime/limits.ts: DELTA_FLUSH_MS); here a burst becomes an even flow. Pure: `useReveal` drives it
 * frame by frame.
 */
export interface Pace {
  /** Letters per second, at least. */
  cps: number;
  /** What waits is written within this time, however much it is: nothing falls further behind. Missing: always `cps`. */
  within?: number;
}

/** A conversation: each burst of a second is spread over a little more than that, so the text never stands still. */
export const STREAM_PACE: Pace = { cps: 45, within: 1_200 };

/** The speed for what waits now; it holds until more text arrives. */
export function speedFor(waiting: number, pace: Pace): number {
  return pace.within ? Math.max(pace.cps, (waiting * 1_000) / pace.within) : pace.cps;
}

/** How much is shown after `elapsedMs` at `speed`; a fraction, so slow speeds add up over frames. */
export function revealed(shown: number, total: number, elapsedMs: number, speed: number): number {
  return Math.min(total, Math.max(shown, 0) + (speed * Math.max(0, elapsedMs)) / 1_000);
}

/** A text is recognised by how it begins and by its length. */
const START_CHARS = 64;
/** What nobody took over this soon was never to be taken over. */
const CARRY_MS = 3_000;
/** Beyond this many, what is too old is swept out. */
const CARRIED_KEPT = 16;

interface Carried {
  start: string;
  length: number;
  shown: number;
  at: number;
}

/**
 * How far each text was written a moment ago, by whoever wrote it. Live text changes its place in the page when it is
 * stored (the line of a run becomes a message of the history): whoever shows the same text next goes on from here
 * instead of showing all of it at once. Only the view keeps this, and only for a moment.
 */
const carried = new Map<object, Carried>();

/** `owner` has written `shown` letters of `text`; written out, it has nothing to hand over. */
export function carry(owner: object, text: string, shown: number, now: number): void {
  const body = text.trim();
  if (shown >= text.length || !body) carried.delete(owner);
  else carried.set(owner, { start: body.slice(0, START_CHARS), length: body.length, shown, at: now });
  if (carried.size > CARRIED_KEPT) for (const [key, entry] of carried) if (now - entry.at > CARRY_MS) carried.delete(key);
}

export function forget(owner: object): void {
  carried.delete(owner);
}

/** How far `text` was written by somebody else a moment ago, or null: then all of it is shown. */
export function carriedOver(text: string, now: number): number | null {
  const body = text.trim();
  let found: number | null = null;
  for (const [key, entry] of carried) {
    if (now - entry.at > CARRY_MS) carried.delete(key);
    // The stored text is what was written, or more of it; never another one that only begins alike and is shorter.
    else if (body.length >= entry.length && body.startsWith(entry.start)) found = Math.max(found ?? 0, Math.min(entry.shown, text.length));
  }
  return found;
}
