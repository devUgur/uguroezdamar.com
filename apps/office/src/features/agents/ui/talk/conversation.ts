import type { SentTo } from "../../types";
import { heardEvent, heardText, interrupted, newAnswer, type Answer } from "./answer";
import type { ListenerHandlers } from "./listener";
import type { SpeakerHandlers } from "./speaker";

/** off: no conversation. listening: the owner's turn. thinking: the partner works on an answer. speaking: it is said. */
export type TalkPhase = "off" | "listening" | "thinking" | "speaking";

export interface TalkState {
  phase: TalkPhase;
  /** What the owner said, as far as it is understood. */
  heard: string;
  /** The sentence the partner says at this moment. */
  saying: string;
}

export const SILENT: TalkState = { phase: "off", heard: "", saying: "" };

/** What listens to the owner, one turn at a time. */
export interface Ears {
  start: () => void;
  stop: () => void;
}

/** What says the partner's sentences, in order. */
export interface Mouth {
  readonly speaking: boolean;
  unlock: () => void;
  say: (text: string, person: string) => void;
  cancel: () => void;
}

export interface ConversationParts {
  /** The person of the office the owner talks with. */
  partner: string;
  ears: (handlers: ListenerHandlers) => Ears;
  mouth: (handlers: SpeakerHandlers) => Mouth;
  /** Sends what the owner said, as the input would; null or not ok: it did not arrive. */
  send: (text: string) => Promise<SentTo | null>;
  onError: (message: string) => void;
  onChange: (state: TalkState) => void;
}

/**
 * A spoken conversation with one person of the office, turn by turn: the owner speaks, a pause sends it as a message,
 * the answer is said aloud while it is written, then it is the owner's turn again. The partner is the agent itself,
 * with its tools and its memory; this only decides whose turn it is and what of the answer is said (ADR 0060, stage V5).
 * While the partner speaks nobody listens: over a loudspeaker the answer would be heard as the next question.
 */
export class Conversation {
  private current: TalkState = SILENT;
  private answer: Answer | null = null;
  /** The partner still writes the step the owner cut off: none of that is said, the next step is. */
  private stale = false;
  /** Counts turns and endings: what an earlier one still brings back belongs to nothing. */
  private turns = 0;
  private readonly ears: Ears;
  private readonly mouth: Mouth;

  constructor(private readonly parts: ConversationParts) {
    this.ears = parts.ears({
      onHeard: (heard) => this.ownerSaid(heard),
      onTurn: (text) => void this.turn(text),
      onError: (message) => {
        this.stop();
        parts.onError(message);
      },
    });
    this.mouth = parts.mouth({ onSaying: (saying) => this.set({ saying }), onDrained: () => this.settle() });
  }

  get state(): TalkState {
    return this.current;
  }

  /** Has to be called from a tap or a key: browsers give the microphone and their voice only then. */
  start(): void {
    if (this.current.phase !== "off") return;
    this.mouth.unlock();
    this.answer = null;
    this.stale = false;
    this.listen();
  }

  stop(): void {
    this.turns += 1;
    this.ears.stop();
    this.mouth.cancel();
    this.answer = null;
    this.set(SILENT);
  }

  /** Cuts the partner off; it is the owner's turn. What the partner goes on to write is in the chat. */
  interrupt(): void {
    if (this.current.phase === "off" || this.current.phase === "listening") return;
    this.mouth.cancel();
    if (this.answer) this.answer = interrupted(this.answer);
    this.listen();
  }

  /** `speaker` wrote `text` live in the conversation `threadId`. */
  wrote(text: string, speaker: string | null, threadId?: string | null): void {
    if (!this.answer || this.stale || !this.mine(speaker, threadId)) return;
    const next = heardText(this.answer, text);
    this.answer = next.answer;
    this.voice(next.say);
  }

  /** An event about `speaker` in the conversation `threadId`. */
  happened(type: string, data: Record<string, unknown>, speaker: string | null, threadId?: string | null): void {
    if (!this.answer || !this.mine(speaker, threadId)) return;
    if (this.stale) {
      // Only a new step, or the end of the run, brings the partner back into the conversation.
      if (type === "thinking") this.stale = false;
      else if (type !== "message" && type !== "stopped" && type !== "error" && type !== "budget_blocked" && type !== "approval_requested") return;
    }
    const next = heardEvent(this.answer, type, data);
    this.answer = next.answer;
    this.voice(this.stale ? [] : next.say);
    this.settle();
  }

  private mine(speaker: string | null, threadId: string | null | undefined): boolean {
    if (speaker !== this.parts.partner) return false;
    return !this.answer?.threadId || !threadId || this.answer.threadId === threadId;
  }

  private set(change: Partial<TalkState>): void {
    const next = { ...this.current, ...change };
    if (next.phase === this.current.phase && next.heard === this.current.heard && next.saying === this.current.saying) return;
    this.current = next;
    this.parts.onChange(next);
  }

  private listen(): void {
    this.set({ phase: "listening", heard: "", saying: "" });
    this.ears.start();
  }

  /** The owner has begun to speak: the turn is his, and nothing the partner still writes is said over him. */
  private ownerSaid(heard: string): void {
    if (this.current.phase !== "listening") return;
    if (heard.trim() && this.answer && !this.answer.muted) this.answer = interrupted(this.answer);
    this.set({ heard });
  }

  private voice(sentences: string[]): void {
    if (!sentences.length || this.current.phase === "off") return;
    this.ears.stop();
    this.set({ phase: "speaking" });
    for (const sentence of sentences) this.mouth.say(sentence, this.parts.partner);
  }

  /** After anything that may have ended the partner's turn: the owner's begins once all of it is said. */
  private settle(): void {
    const { phase } = this.current;
    if (phase === "off" || phase === "listening" || this.mouth.speaking) return;
    if (this.answer?.done) this.listen();
    else this.set({ phase: "thinking", saying: "" });
  }

  private async turn(text: string): Promise<void> {
    const turn = (this.turns += 1);
    // An answer that has not ended is still being written: the partner reads this message at its next step.
    this.stale = this.answer !== null && !this.answer.done;
    this.answer = newAnswer();
    this.set({ phase: "thinking", heard: text, saying: "" });
    let sent: SentTo | null = null;
    let failure = "";
    try {
      sent = await this.parts.send(text);
      if (!sent?.ok) failure = sent?.error ?? sent?.message ?? "Die Nachricht ist nicht angekommen.";
    } catch (error) {
      failure = error instanceof Error ? error.message : "Die Nachricht konnte nicht gesendet werden.";
    }
    if (turn !== this.turns) return;
    if (failure) {
      this.parts.onError(failure);
      this.answer = null;
      this.stale = false;
      if (this.current.phase === "thinking") this.listen();
      return;
    }
    if (this.answer) this.answer = { ...this.answer, threadId: sent?.threadId ?? null };
    // The partner was not at work after all: there is no step to wait out.
    if (!sent?.busy) this.stale = false;
  }
}
