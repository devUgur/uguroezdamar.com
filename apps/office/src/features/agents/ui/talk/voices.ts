/** The part of a browser voice that choosing one needs. */
export interface VoiceLike {
  name: string;
  lang: string;
  localService?: boolean;
  default?: boolean;
}

/** Names browsers give their better voices. */
const BETTER = /natural|neural|premium|enhanced|erweitert|online|siri/iu;
/** Voices made for effect, not for talking (Safari lists dozens). */
const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|eloquence/iu;

function stableIndex(key: string, length: number): number {
  let sum = 0;
  for (const letter of key) sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) >>> 0;
  return sum % length;
}

/**
 * The voice `key` (a person of the office) speaks with, of those the browser has for `language`: always the same one
 * for the same person, a different one per person where there are several, the better ones first. Null: the browser
 * has no voice for the language and takes its own default.
 */
export function pickVoice<T extends VoiceLike>(voices: readonly T[], language: string, key: string): T | null {
  const short = language.toLowerCase().split("-")[0] ?? "";
  const fitting = voices.filter((voice) => voice.lang.toLowerCase().replace("_", "-").split("-")[0] === short && !NOVELTY.test(voice.name));
  if (!fitting.length) return null;
  const better = fitting.filter((voice) => BETTER.test(voice.name));
  const pool = [...(better.length ? better : fitting)].sort((a, b) => a.name.localeCompare(b.name));
  return pool[stableIndex(key, pool.length)] ?? null;
}
