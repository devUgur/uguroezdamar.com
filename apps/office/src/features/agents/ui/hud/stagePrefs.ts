import { BUBBLE_KINDS, type BubbleKind } from "../bubbles/bubbles";

/** How somebody likes to see the office. It stays in this browser; nothing of it belongs to the work. */
export interface StagePrefs {
  mode: "3d" | "2d";
  /**
   * Name tags over the figures. Stored as "names": the older "labels" said "all" for everybody who never chose, so
   * everybody starts once with the quiet default.
   */
  names: NameTags;
  quality: "auto" | "high" | "low";
  inspectorOpen: boolean;
  /** Width of the inspector in pixels. */
  inspectorWidth: number;
  /** Speech bubbles over the figures; off until asked for. */
  bubbles: boolean;
  bubbleKinds: BubbleKind[];
  /** Agents whose bubbles stay hidden; new agents speak by default. */
  bubbleMuted: string[];
  /** Only the agent selected in the office speaks, when one is selected. */
  bubbleOnlySelected: boolean;
  /** With bubbles off, whoever is selected still speaks. */
  bubbleSelected: boolean;
  /** Text shows while it is written, not only once it is finished. */
  bubbleWriting: boolean;
  /** More of what is said in one bubble. */
  bubbleLong: boolean;
  /** compact: the newest few short lines over a head; chat: every line, rising to the top of the window. */
  bubbleDensity: BubbleDensity;
  /** The list of who works on what at this moment, under the bar on the left. */
  nowList: boolean;
  /** The run of whoever is selected, live over the input, while the inspector is closed. */
  stream: boolean;
  /** Clicking somebody flies the camera to them and stays with them. */
  cameraFollow: boolean;
  /** All text of the office a step smaller or larger; small steps, so nothing breaks. */
  textSize: TextSize;
  /** In a spoken conversation: whether the owner may speak into the partner's words. */
  talkOver: TalkOver;
  /** Who speaks in a spoken conversation: the agent itself in a human voice, a speech model that only chats, or the agent in the device's voice. */
  talkVoice: TalkVoice;
  /** The language of a conversation with the human voice. */
  talkLanguage: TalkLanguage;
}

/** Who wears a name tag: whoever is selected or under the pointer, also who works or waits, everybody, nobody. */
export const NAME_TAGS = ["selected", "work", "all", "none"] as const;
export type NameTags = (typeof NAME_TAGS)[number];

/**
 * auto: at a computer, where listening and speaking at once is known to work; not on a phone or tablet, where some
 * browsers fall silent as soon as the microphone is open.
 */
export const TALK_OVER = ["auto", "on", "off"] as const;
export type TalkOver = (typeof TALK_OVER)[number];

/**
 * agent: the agent itself, with its tools and its memory, heard and spoken by models on the platform's own GPU: a
 *   human voice, and the owner can speak into it.
 * chat: a speech model with a human voice that only talks; both sides speak at once, it knows a card about the person.
 * browser: the agent itself, heard and read aloud by the device: no GPU, the quality the device has.
 */
export const TALK_VOICES = ["agent", "chat", "browser"] as const;
export type TalkVoice = (typeof TALK_VOICES)[number];

/** The languages the human voices speak and understand (apps/api/src/voice/card.ts), each by its own name. */
export const TALK_LANGUAGES = [
  { code: "de", label: "Deutsch" },
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "pt", label: "Português" },
  { code: "ru", label: "Русский" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "zh", label: "中文" },
] as const;
export type TalkLanguage = (typeof TALK_LANGUAGES)[number]["code"];
const TALK_LANGUAGE_CODES = TALK_LANGUAGES.map((language) => language.code);

export const TEXT_SIZES = ["compact", "normal", "large"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

export const BUBBLE_DENSITIES = ["compact", "chat"] as const;
export type BubbleDensity = (typeof BUBBLE_DENSITIES)[number];

/** Who speaks: everybody, whoever is selected, or nobody. */
export type Speakers = "all" | "selected" | "none";

export function speakersOf(prefs: StagePrefs): Speakers {
  if (prefs.bubbles) return prefs.bubbleOnlySelected ? "selected" : "all";
  return prefs.bubbleSelected ? "selected" : "none";
}

export function withSpeakers(speakers: Speakers): Partial<StagePrefs> {
  return { bubbles: speakers === "all", bubbleOnlySelected: false, bubbleSelected: speakers === "selected" };
}

export const DEFAULT_PREFS: StagePrefs = { mode: "3d", names: "selected", quality: "auto", inspectorOpen: true, inspectorWidth: 384, bubbles: false, bubbleKinds: [...BUBBLE_KINDS], bubbleMuted: [], bubbleOnlySelected: false, bubbleSelected: true, bubbleWriting: true, bubbleLong: false, bubbleDensity: "compact", nowList: true, stream: true, cameraFollow: true, textSize: "normal", talkOver: "auto", talkVoice: "agent", talkLanguage: "de" };

/** An agent, or the developer of one seat ("developer@node:…"). */
const AGENT_ID = /^[A-Za-z0-9-]{1,60}(?:@[A-Za-z0-9:-]{1,70})?$/;

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.find((option) => option === value) ?? fallback;
}

/** Whatever is stored, the result is valid: an older version or a hand-edited value falls back field by field. */
export function parsePrefs(stored: string | null): StagePrefs {
  let value: Partial<Record<keyof StagePrefs, unknown>> = {};
  try {
    const parsed: unknown = JSON.parse(stored ?? "{}");
    if (parsed && typeof parsed === "object") value = parsed;
  } catch {
    /* not JSON: the defaults */
  }
  return {
    mode: oneOf(value.mode, ["3d", "2d"], DEFAULT_PREFS.mode),
    names: oneOf(value.names, NAME_TAGS, DEFAULT_PREFS.names),
    quality: oneOf(value.quality, ["auto", "high", "low"], DEFAULT_PREFS.quality),
    inspectorOpen: typeof value.inspectorOpen === "boolean" ? value.inspectorOpen : DEFAULT_PREFS.inspectorOpen,
    inspectorWidth: typeof value.inspectorWidth === "number" && value.inspectorWidth >= 300 && value.inspectorWidth <= 1200 ? Math.round(value.inspectorWidth) : DEFAULT_PREFS.inspectorWidth,
    bubbles: value.bubbles === true,
    bubbleKinds: Array.isArray(value.bubbleKinds) ? BUBBLE_KINDS.filter((kind) => (value.bubbleKinds as unknown[]).includes(kind)) : [...DEFAULT_PREFS.bubbleKinds],
    bubbleMuted: Array.isArray(value.bubbleMuted) ? value.bubbleMuted.filter((id): id is string => typeof id === "string" && AGENT_ID.test(id)).slice(0, 100) : [],
    bubbleOnlySelected: value.bubbleOnlySelected === true,
    bubbleSelected: value.bubbleSelected !== false,
    bubbleWriting: value.bubbleWriting !== false,
    bubbleLong: value.bubbleLong === true,
    bubbleDensity: oneOf(value.bubbleDensity, BUBBLE_DENSITIES, DEFAULT_PREFS.bubbleDensity),
    nowList: value.nowList !== false,
    stream: value.stream !== false,
    cameraFollow: value.cameraFollow !== false,
    textSize: oneOf(value.textSize, TEXT_SIZES, DEFAULT_PREFS.textSize),
    talkOver: oneOf(value.talkOver, TALK_OVER, DEFAULT_PREFS.talkOver),
    talkVoice: oneOf(value.talkVoice, TALK_VOICES, DEFAULT_PREFS.talkVoice),
    talkLanguage: oneOf(value.talkLanguage, TALK_LANGUAGE_CODES, DEFAULT_PREFS.talkLanguage),
  };
}
