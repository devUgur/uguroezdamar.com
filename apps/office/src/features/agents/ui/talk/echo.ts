/**
 * Telling the owner's voice from the partner's own: while the partner speaks, the microphone hears the loudspeaker
 * too, and the browser's speech recognition writes down both. What it writes is compared with what the partner says:
 * words that come back in the order they were said are an echo, anything else is the owner speaking into it.
 */

/** So many of the last words heard are looked at; what came before was judged when it was heard. */
const TAIL_WORDS = 10;
/** This many words of the owner's own make it his turn. One alone may be a word the recognition got wrong. */
const OWN_WORDS = 2;
/**
 * So many, where the partner said every one of them in this answer and they only come in another order: the
 * recognition makes "und die" of the loudspeaker's "und auf deine", and two such words are not the owner yet.
 */
const OWN_KNOWN_WORDS = 4;
/** One of these is enough, where the partner did not just say it. */
export const STOP_WORDS = new Set(["stopp", "stop", "halt", "warte", "moment", "sekunde", "ruhe"]);
/** An echo comes back in order; the recognition drops or adds a word now and then. */
const REACH = 2;

/** Words as they are compared: lower case, letters and digits only. */
export function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** At most `limit` letters changed, added or left out between `a` and `b`. */
function within(a: string, b: string, limit: number): boolean {
  if (Math.abs(a.length - b.length) > limit) return false;
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
      next.push(cost);
      best = Math.min(best, cost);
    }
    if (best > limit) return false;
    row = next;
  }
  return (row[b.length] ?? limit + 1) <= limit;
}

/** The same word, or what a recognition makes of it: a letter off, or one half of a compound. */
export function soundsLike(heard: string, said: string): boolean {
  if (heard === said) return true;
  if (heard.length < 4 || said.length < 4) return false;
  if (heard.includes(said) || said.includes(heard)) return true;
  return within(heard, said, Math.max(heard.length, said.length) >= 8 ? 2 : 1);
}

export interface Overheard {
  /** The owner speaks: the partner is to be silent. */
  owner: boolean;
  /** What the owner said so far, from his first word on; "" where it was only a word to stop the partner. */
  words: string;
}

const ECHO: Overheard = { owner: false, words: "" };

/**
 * `heard` is what the recognition understood while the partner said `spoken` (everything of this answer so far).
 * The owner speaks when the end of it holds words of his own: two that do not come back in the partner's order, or
 * one word that tells the partner to stop.
 */
export function overheard(heard: string, spoken: string): Overheard {
  const raw = heard.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word));
  const from = Math.max(0, raw.length - TAIL_WORDS);
  const tail = raw.slice(from).map((word) => wordsOf(word).join(""));
  const said = wordsOf(spoken);
  /** Where in what the partner said each word heard may come from. */
  const places = tail.map((word) => said.flatMap((other, place) => (soundsLike(word, other) ? [place] : [])));
  const echoed = (index: number): boolean => {
    const here = places[index] ?? [];
    // One word alone cannot be placed: it is an echo if the partner said it at all.
    if (tail.length === 1) return here.length > 0;
    for (let step = -REACH; step <= REACH; step += 1) {
      const there = step === 0 ? undefined : places[index + step];
      if (there?.some((other) => here.some((place) => Math.abs(other - place - step) <= 1))) return true;
    }
    return false;
  };
  const own = tail.flatMap((word, index) => (word.length > 1 && !echoed(index) ? [index] : []));
  const stop = own.find((index) => STOP_WORDS.has(tail[index] ?? "") && !(places[index] ?? []).length);
  const unsaid = own.some((index) => !(places[index] ?? []).length);
  if (own.length < (unsaid ? OWN_WORDS : OWN_KNOWN_WORDS) && stop === undefined) return ECHO;
  const first = own[0] ?? 0;
  const words = raw.slice(from + first);
  // Only told to be silent: that is no message to the partner.
  const only = words.every((word) => STOP_WORDS.has(wordsOf(word).join("")));
  return { owner: true, words: only ? "" : words.join(" ") };
}
