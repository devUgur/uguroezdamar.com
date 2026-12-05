import { unsaid } from "../bubbles/voice";
import { NO_SPEECH, takeSpeech, type SpeechText } from "./speechText";

/**
 * One answer of an agent in a spoken conversation: what of it was written live, what of that can be said, and whether
 * it is over. It is fed by the text being written and by the events of its conversation, as the speech bubbles are.
 */
export interface Answer {
  /** The conversation it is written in; null until the message that asks for it is accepted. */
  threadId: string | null;
  /** What the current step wrote live, to know it again when it is stored. */
  live: string;
  /**
   * What the step wrote whose tool calls began: an answer with a tool beside it (the choices it offers) is stored
   * after that tool ran, and is the same text, not a new one.
   */
  closed: string;
  speech: SpeechText;
  /** Letters said so far. */
  spoken: number;
  /** The rest is not said: the owner interrupted, or the answer is longer than anybody listens to. */
  muted: boolean;
  /** The turn is the owner's again. */
  done: boolean;
}

/** More than this of one answer is not said; the chat has all of it. */
export const ANSWER_CHARS = 1_500;
export const REST_NOTE = "Den Rest findest du im Chat.";
export const APPROVAL_NOTE = "Dafür brauche ich deine Freigabe. Sie wartet im Office.";
export const FAILED_NOTE = "Das hat gerade nicht geklappt. Der Grund steht im Chat.";
export const LIMIT_NOTE = "Das Limit für heute ist erreicht.";

export function newAnswer(threadId: string | null = null): Answer {
  return { threadId, live: "", closed: "", speech: NO_SPEECH, spoken: 0, muted: false, done: false };
}

interface Heard {
  answer: Answer;
  /** What is to be said now, in order. */
  say: string[];
}

/** `answer` once `sentences` are said: up to the limit, then one remark and silence. */
function saying(answer: Answer, sentences: string[]): Heard {
  if (answer.muted) return { answer, say: [] };
  const say: string[] = [];
  let { spoken } = answer;
  for (const sentence of sentences) {
    if (spoken >= ANSWER_CHARS) return { answer: { ...answer, spoken, muted: true }, say: [...say, REST_NOTE] };
    say.push(sentence);
    spoken += sentence.length;
  }
  return { answer: { ...answer, spoken }, say };
}

/** Text was written live. */
export function heardText(answer: Answer, text: string): Heard {
  const taken = takeSpeech(answer.speech, text);
  return saying({ ...answer, live: answer.live + text, speech: taken.state, done: false }, taken.say);
}

/** What is written but not said is said as far as it got: the step that wrote it is over. */
function closeStep(answer: Answer): Heard {
  const taken = takeSpeech(answer.speech, "", true);
  return saying({ ...answer, live: "", closed: answer.live || answer.closed, speech: NO_SPEECH }, taken.say);
}

/** An event of the answer's conversation. */
export function heardEvent(answer: Answer, type: string, data: Record<string, unknown>): Heard {
  switch (type) {
    case "thinking": {
      // A new step: what the last one wrote beside its tool calls was said; the next text is another one.
      const closed = closeStep(answer);
      return { answer: { ...closed.answer, closed: "" }, say: closed.say };
    }
    case "tool_call":
      // The step's text is over and said. It is remembered: stored with this step, it is not said again.
      return closeStep(answer);
    case "message": {
      // The answer is stored. Said is only what was not written live: all of it when the connection came late.
      const stored = typeof data.text === "string" ? data.text : "";
      const missing = unsaid(answer.live || answer.closed, stored);
      const before = closeStep(answer);
      const more = takeSpeech(NO_SPEECH, missing ?? stored, true);
      const after = saying(before.answer, more.say);
      return { answer: { ...after.answer, done: true }, say: [...before.say, ...after.say] };
    }
    case "approval_requested":
      return ended(answer, APPROVAL_NOTE);
    case "error":
      return ended(answer, FAILED_NOTE);
    case "budget_blocked":
      return ended(answer, LIMIT_NOTE);
    case "stopped":
      return ended(answer, "");
    default:
      return { answer, say: [] };
  }
}

function ended(answer: Answer, note: string): Heard {
  const before = closeStep(answer);
  return { answer: { ...before.answer, done: true }, say: note && !answer.muted ? [...before.say, note] : before.say };
}

/** The owner interrupted: nothing more of this answer is said. */
export function interrupted(answer: Answer): Answer {
  return { ...answer, muted: true, speech: NO_SPEECH };
}
