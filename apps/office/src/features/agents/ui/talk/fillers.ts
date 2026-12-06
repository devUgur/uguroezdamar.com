/**
 * The small things a person says in a conversation so the other one knows he was heard: that he is looking something
 * up, that he is still at it, that he noticed being interrupted. The agent says such things itself when it is told to
 * speak (apps/api/src/tools/team.ts, voiceRule); these fill the silence where it did not, or could not yet: a tool runs
 * before it wrote a word, or its model takes its time. Said in the partner's voice, never stored, never sent.
 */
export interface Fillers {
  /** The owner cut in and has said what he wants: heard, before the answer comes. */
  cutIn: readonly string[];
  /** Nothing came for a few seconds. */
  moment: readonly string[];
  /** Still nothing, a good while later. */
  still: readonly string[];
  /** A tool begins before the agent said anything; by what the tool is for. */
  tools: Readonly<Record<ToolKind, readonly string[]>>;
}

export type ToolKind = "code" | "work" | "team" | "memory" | "run" | "hand" | "other";

const DE: Fillers = {
  cutIn: ["Okay.", "Alles klar.", "Ah, okay.", "Verstehe.", "Klar."],
  moment: ["Einen Moment.", "Sekunde.", "Moment, ich überlege.", "Kurzen Augenblick."],
  still: ["Ich bin noch dran.", "Dauert noch einen Moment.", "Gleich hab ich es.", "Ich brauch noch kurz."],
  tools: {
    code: ["Ich schau kurz ins Repository.", "Moment, ich seh mir den Code an.", "Ich guck kurz in die Dateien."],
    work: ["Ich seh kurz in die Tickets.", "Moment, ich schau auf die Tafel.", "Ich guck, was an Arbeit da ist."],
    team: ["Ich schau kurz, was gerade läuft.", "Moment, ich seh nach, wer woran sitzt.", "Ich hol mir kurz den Stand."],
    memory: ["Ich schau kurz in meine Notizen.", "Moment, das such ich raus.", "Ich seh nach, was wir dazu wissen."],
    run: ["Ich probier das kurz aus.", "Moment, ich lass das einmal laufen.", "Ich prüf das eben."],
    hand: ["Ich geb das gleich weiter.", "Moment, ich leite das ein.", "Das stoß ich eben an."],
    other: ["Moment, ich schau kurz nach.", "Ich seh eben nach.", "Lass mich kurz nachsehen."],
  },
};

const EN: Fillers = {
  cutIn: ["Okay.", "Sure.", "Ah, okay.", "Got it.", "Right."],
  moment: ["One moment.", "Just a second.", "Let me think.", "Give me a moment."],
  still: ["Still on it.", "This takes a moment longer.", "Almost there.", "I need a little longer."],
  tools: {
    code: ["Let me check the repository.", "One moment, I'm looking at the code.", "I'll have a quick look at the files."],
    work: ["Let me check the tickets.", "One moment, I'm looking at the board.", "I'll see what work there is."],
    team: ["Let me see what's going on right now.", "One moment, I'm checking who's on what.", "I'll get the current state."],
    memory: ["Let me check my notes.", "One moment, I'll look that up.", "I'll see what we know about that."],
    run: ["Let me try that quickly.", "One moment, I'll run that once.", "I'll check that now."],
    hand: ["I'll pass that on.", "One moment, I'm setting that up.", "I'll kick that off."],
    other: ["One moment, let me check.", "I'll have a quick look.", "Let me look into that."],
  },
};

const BY_LANGUAGE: Readonly<Record<string, Fillers>> = { de: DE, en: EN };

/** The fillers of a language; null where there are none, and the conversation then says only what the agent writes. */
export function fillersOf(language: string): Fillers | null {
  return BY_LANGUAGE[language] ?? null;
}

/** What a tool of the agents is for, by its name (apps/api/src/tools). */
export function toolKind(tool: string): ToolKind {
  if (/^(repo_(read|list|search|check)|github_|code_|graph_)/.test(tool)) return "code";
  if (/^(sandbox_|preview_)/.test(tool)) return "run";
  if (/^(repo_(commit|open|create)|delegate|initiative_|plan_|sprint_|task_(create|refine)|work_amend|project_register)/.test(tool)) return "hand";
  if (/^(tasks?_|projects?_)/.test(tool)) return "work";
  if (/^(team_status|situation)$/.test(tool)) return "team";
  if (/^(memory_|knowledge_)/.test(tool)) return "memory";
  return "other";
}

/**
 * All of them, the likeliest first: the speech service makes their audio while nothing else is said, so that a
 * reaction begins at once and not after its synthesis.
 */
export function phrasesOf(fillers: Fillers): string[] {
  const tools = Object.values(fillers.tools).flat();
  return [...new Set([...fillers.cutIn, ...fillers.moment, ...tools, ...fillers.still])];
}

/** What the office said for the partner: that it heard ("ack"), or that it is at it ("hold"). */
export type FillerKind = "ack" | "hold";

const ACK_WORDS = new Set(
  "ah aha ach oh okay ok oke alles klar verstehe verstanden gut ja jo stimmt so kein problem hm mhm na sure got it right i see alright yes yeah no".split(" "),
);
const ACK_LEAD = /^(?:(?:ah|aha|ach so|ach|oh|okay|ok|alles klar|verstehe|verstanden|klar|gut|stimmt|kein problem|sure|got it|right|i see|alright)[,!.]\s+)+/i;
const HOLD =
  /^(?:(?:ah|oh|okay|ok|gut|klar|hm|ja)[,.!]?\s+)?(?:(?:einen?\s+)?(?:kurzen?\s+)?(?:moment|augenblick|sekunde)(?:\s+(?:bitte|mal|kurz))?\b|ich\s+(?:schaue?|sehe?|gucke?|pr(?:ü|ue)fe?|checke?|suche?|hole?|lese?)\s+(?:(?:mir|das|es|da)\s+){0,2}(?:mal\s+)?(?:kurz|eben|gleich|schnell|mal|nach)\b|lass\s+mich\s+(?:mal\s+)?(?:kurz|eben|schnell|mal)\b|(?:one|just a|give me a)\s+(?:moment|second|sec)\b|let\s+me\s+(?:check|see|look|think|have)\b|i(?:'|\u2019)ll\s+(?:check|look|have)\b)/i;

const wordsOf = (sentence: string) => sentence.toLowerCase().replace(/[^\p{L}\p{N}\s'\u2019]/gu, " ").split(/\s+/).filter(Boolean);

/**
 * `sentence` of the partner without what the office said for it a moment ago: "" where all of it is such a remark.
 * After "Okay." an "Ah, okay." of its own is the same thing twice, and "Okay, der Build ist rot." begins with it;
 * after "Einen Moment." so is "Moment, ich schau kurz nach.". A sentence that says more than that is kept whole.
 */
export function withoutEcho(sentence: string, kind: FillerKind): string {
  const words = wordsOf(sentence);
  if (kind === "hold") return words.length <= 9 && HOLD.test(sentence.trim()) ? "" : sentence;
  if (words.length <= 4 && words.every((word) => ACK_WORDS.has(word))) return "";
  const rest = sentence.trim().replace(ACK_LEAD, "");
  if (rest === sentence.trim() || !rest) return sentence;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** One of `phrases`, another one each time `count` goes up. */
export function pick(phrases: readonly string[], count: number): string {
  return phrases[((count % phrases.length) + phrases.length) % phrases.length] ?? "";
}
