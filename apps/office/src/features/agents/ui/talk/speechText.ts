/**
 * What an agent writes, as it can be said aloud while it is written: sentence by sentence, without code, tables,
 * markup and emojis. Text comes in pieces of any size; a sentence is given out when it has ended, a block of code or a
 * table once, as one remark. Follows the text path of ADR 0060 (docs/architecture/agent-voice.md, section 3).
 */
export interface SpeechText {
  /** Written but not said yet: a line that has not ended. */
  rest: string;
  /** Inside a block of code. */
  fence: boolean;
  /** The remark made last, so several blocks in a row are one remark. */
  noted: "code" | "table" | null;
}

export const NO_SPEECH: SpeechText = { rest: "", fence: false, noted: null };
export const CODE_NOTE = "Den Code findest du im Chat.";
export const TABLE_NOTE = "Die Tabelle steht im Chat.";

/** Inline code this short, of plain words, is said; anything else is for reading. */
const SAID_CODE_CHARS = 24;
/** One utterance: some browsers cut a voice off after about fifteen seconds. */
const UTTERANCE_CHARS = 220;

const ABBREVIATIONS = "z|B|d|h|u|a|o|ä|bzw|ca|usw|Dr|Prof|Nr|Str|ggf|evtl|inkl|vgl|Abs|Mr|Mrs|etc|e\\.g|i\\.e";
/** A sentence ends at its mark, followed by a space. Not at the number of a list or a date, and not at an abbreviation. */
const SENTENCE_END = new RegExp(`(?:[!?]|:|(?<!(?:^|\\s)\\d{1,3})(?<!(?:^|[\\s(])(?:${ABBREVIATIONS}))\\.)["”“)\\]]*(?:\\s+|$)`, "gu");

/** One line without its markup. */
export function sayable(line: string): string {
  return line
    .replace(/^\s*(?:#{1,6}|>+|[-*+]|\d{1,3}[.)])\s+/u, "")
    .replace(/^\s*[-*_]{3,}\s*$/u, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/https?:\/\/(?:www\.)?([^\s/)]+)[^\s)]*/gu, "$1")
    .replace(/`([^`]*)`/gu, (_, code: string) => (code.length <= SAID_CODE_CHARS && /^[\p{L}\p{N} ._-]+$/u.test(code) ? code : ""))
    .replace(/\*\*|__|~~|\*/gu, "")
    .replace(/(?<![\p{L}\p{N}])_([^_]+)_(?![\p{L}\p{N}])/gu, "$1")
    .replace(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/gu, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

/** A sentence too long for one utterance, cut at its commas, else at its words. */
function utterances(sentence: string): string[] {
  const parts: string[] = [];
  let rest = sentence;
  while (rest.length > UTTERANCE_CHARS) {
    const window = rest.slice(0, UTTERANCE_CHARS);
    const comma = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "), window.lastIndexOf(" – "));
    const cut = comma > UTTERANCE_CHARS / 3 ? comma + 1 : Math.max(window.lastIndexOf(" "), 1);
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return rest ? [...parts, rest] : parts;
}

/** The sentences of sayable text; what has no letter or digit is not said. */
export function sentencesOf(text: string): string[] {
  const found: string[] = [];
  let from = 0;
  for (const match of text.matchAll(SENTENCE_END)) {
    found.push(text.slice(from, match.index + match[0].length));
    from = match.index + match[0].length;
  }
  found.push(text.slice(from));
  return found.map((sentence) => sentence.trim()).filter((sentence) => /[\p{L}\p{N}]/u.test(sentence)).flatMap(utterances);
}

/** Where the last ended sentence of `text` ends; 0: none has ended yet. */
function lastEnd(text: string): number {
  let end = 0;
  for (const match of text.matchAll(SENTENCE_END)) if (/\s$/u.test(match[0])) end = match.index + match[0].length;
  return end;
}

/** Nothing in it is still open: inline code, a link. */
function closed(text: string): boolean {
  return (text.match(/`/gu)?.length ?? 0) % 2 === 0 && !/\[[^\]]*$|\]\([^)]*$/u.test(text);
}

/**
 * `state` after `text` more was written, and what can be said now. `final`: nobody goes on writing, so what is left is
 * said as far as it got.
 */
export function takeSpeech(state: SpeechText, text: string, final = false): { state: SpeechText; say: string[] } {
  const lines = (state.rest + text).split("\n");
  const tail = final ? "" : (lines.pop() ?? "");
  let { fence, noted } = state;
  const say: string[] = [];
  const remark = (kind: "code" | "table", words: string) => {
    if (noted !== kind) say.push(words);
    noted = kind;
  };
  const prose = (line: string) => {
    const sentences = sentencesOf(sayable(line));
    if (sentences.length) noted = null;
    say.push(...sentences);
  };
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(?:```|~~~)/u.test(trimmed)) {
      // A block opened and closed on one line stays one remark.
      if (!fence) remark("code", CODE_NOTE);
      if (!(trimmed.length > 6 && /(?:```|~~~)$/u.test(trimmed))) fence = !fence;
    } else if (fence) continue;
    else if (trimmed.startsWith("|")) remark("table", TABLE_NOTE);
    else prose(line);
  }
  // The line still being written: its ended sentences, unless it may yet become code or a table.
  let rest = tail;
  if (!fence && tail && !/^\s*[`~|]/u.test(tail)) {
    const end = lastEnd(tail);
    if (end && closed(tail.slice(0, end))) {
      prose(tail.slice(0, end));
      rest = tail.slice(end);
    }
  }
  return { state: { rest, fence, noted }, say };
}
