import type { SentTo } from "../../types";
import { heardEvent, heardText, interrupted, newAnswer, type Answer } from "./answer";
import { overheard } from "./echo";
import { pick, toolKind, withoutEcho, type FillerKind, type Fillers } from "./fillers";
import type { ListenerHandlers } from "./listener";
import type { SpeakerHandlers } from "./speaker";

/**
 * off: no conversation. waking: the voice is on its way (a human voice wakes up first). listening: the owner's turn.
 * thinking: the partner works on an answer. speaking: it is said.
 */
export type TalkPhase = "off" | "waking" | "listening" | "thinking" | "speaking";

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
  /** The owner's turn; `said` is what he said already. */
  start: (said?: string) => void;
  /** The partner's turn: what is heard is passed on, nothing of it is a turn. */
  overhear: () => void;
  stop: () => void;
}

/** What says the partner's sentences, in order. */
export interface Mouth {
  readonly speaking: boolean;
  unlock: () => void;
  say: (text: string, person: string) => void;
  cancel: () => void;
}

/** What goes with a message that was spoken (the agent API's VoiceTurn). */
export interface SpokenTurn {
  /** The owner spoke into the answer: the sentence he heard last, "" where nothing was being said. */
  cutOff?: string;
}

/** Nothing came for this long after the owner's turn: the partner says that it needs a moment. */
export const MOMENT_MS = 3_500;
/** And this long after anything it said, while it still works: that it is still at it. */
export const STILL_MS = 11_000;
/** More often than this in one answer it would be a waiting loop, not a person. */
const MOST_REMINDERS = 3;

export interface ConversationParts {
  /** The person of the office the owner talks with. */
  partner: string;
  ears: (handlers: ListenerHandlers) => Ears;
  mouth: (handlers: SpeakerHandlers) => Mouth;
  /** Sends what the owner said, as the input would, marked as spoken; null or not ok: it did not arrive. */
  send: (text: string, turn: SpokenTurn) => Promise<SentTo | null>;
  /** The small things said while the partner works (fillers.ts); null: only what the partner writes is said. */
  fillers?: () => Fillers | null;
  onError: (message: string) => void;
  onChange: (state: TalkState) => void;
  /**
   * Ears and mouth that have to be woken first (a voice on a GPU that sleeps): the conversation waits for it before
   * the owner's first turn, and `rest` lets them sleep again when it ends. Called inside the tap that starts it.
   */
  wake?: () => Promise<void>;
  rest?: () => void;
  /**
   * The owner may speak into the partner's words: the ears stay open while the partner has the turn. Without it
   * nobody listens then, and the owner interrupts with a button.
   */
  overhears?: () => boolean;
}

/**
 * A spoken conversation with one person of the office, turn by turn: the owner speaks, a pause sends it as a message,
 * the answer is said aloud while it is written, then it is the owner's turn again. The partner is the agent itself,
 * with its tools and its memory; this only decides whose turn it is and what of the answer is said (ADR 0060, stage V5).
 *
 * The owner can speak into the partner's words. The microphone hears the loudspeaker too, so what is heard while the
 * partner speaks is compared with what the partner says (`overheard`): its own words coming back are let pass, the
 * owner's silence it at once and begin his turn with what he said. Where that is switched off, nobody listens while
 * the partner speaks.
 */
export class Conversation {
  private current: TalkState = SILENT;
  private answer: Answer | null = null;
  /** The partner still writes the step the owner cut off: none of that is said, the next step is. */
  private stale = false;
  /** Everything of this answer handed to the mouth: what may come back over the loudspeaker. */
  private voiced = "";
  /** Counts turns and endings: what an earlier one still brings back belongs to nothing. */
  private turns = 0;
  /** The owner cut the partner off: the sentence he heard last. Null: his turn began in the ordinary way. */
  private cut: string | null = null;
  /** The partner has said nothing of its own in this answer yet. */
  private quiet = true;
  /** Fillers said so far in this conversation, so no two in a row are the same; and reminders in this answer. */
  private filled = 0;
  private reminded = 0;
  /** What the office said for the partner last; the partner's next sentence is not said where it repeats that. */
  private echo: FillerKind | null = null;
  /** The partner is writing: a sentence is on its way, and nothing is said into it. */
  private writing = false;
  private patience: ReturnType<typeof setTimeout> | null = null;
  private readonly ears: Ears;
  private readonly mouth: Mouth;

  constructor(private readonly parts: ConversationParts) {
    this.ears = parts.ears({
      onHeard: (heard) => this.ownerSaid(heard),
      onTurn: (text) => void this.turn(text),
      onOverheard: (text) => this.meanwhile(text),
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
    this.voiced = "";
    this.cut = null;
    if (!this.parts.wake) return this.listen();
    const turn = (this.turns += 1);
    this.set({ phase: "waking", heard: "", saying: "" });
    this.parts.wake().then(
      () => {
        if (turn === this.turns && this.current.phase === "waking") this.listen();
      },
      (error: unknown) => {
        if (turn !== this.turns) return;
        this.stop();
        this.parts.onError(error instanceof Error && error.message ? error.message : "Das Gespräch konnte nicht beginnen.");
      },
    );
  }

  stop(): void {
    this.turns += 1;
    this.calm();
    this.ears.stop();
    this.mouth.cancel();
    this.parts.rest?.();
    this.answer = null;
    this.set(SILENT);
  }

  /** Cuts the partner off; it is the owner's turn. What the partner goes on to write is in the chat. */
  interrupt(): void {
    if (this.current.phase === "off" || this.current.phase === "listening") return;
    this.silence();
  }

  /** `speaker` wrote `text` live in the conversation `threadId`. */
  wrote(text: string, speaker: string | null, threadId?: string | null): void {
    if (!this.answer || this.stale || !this.mine(speaker, threadId)) return;
    const next = heardText(this.answer, text);
    this.answer = next.answer;
    this.writing = true;
    this.voice(this.own(next.say));
  }

  /** An event about `speaker` in the conversation `threadId`. */
  happened(type: string, data: Record<string, unknown>, speaker: string | null, threadId?: string | null): void {
    if (!this.answer || !this.mine(speaker, threadId)) return;
    if (this.stale) {
      // Only a new step, or the end of the run, brings the partner back into the conversation.
      if (type === "thinking") this.stale = false;
      else if (type !== "message" && type !== "stopped" && type !== "error" && type !== "budget_blocked" && type !== "models_busy" && type !== "approval_requested") return;
    }
    const next = heardEvent(this.answer, type, data);
    this.answer = next.answer;
    if (type === "thinking" || type === "tool_call") this.writing = false;
    const say = this.stale ? [] : this.own(next.say);
    // A tool begins and the partner has not said a word: it says what it is doing, as a person would.
    const fillers = type === "tool_call" && this.quiet && !this.answer.muted ? this.parts.fillers?.() : null;
    if (fillers) {
      this.quiet = false;
      this.echo = "hold";
      say.push(pick(fillers.tools[toolKind(typeof data.tool === "string" ? data.tool : "")], (this.filled += 1)));
    }
    this.voice(say);
    this.settle();
  }

  /**
   * The partner's sentences as they are said: its first one after a remark of the office is left out where it says
   * the same again ("Okay." twice, "Moment" twice).
   */
  private own(sentences: string[]): string[] {
    if (!sentences.length) return sentences;
    const echo = this.echo;
    this.echo = null;
    this.quiet = false;
    if (!echo) return sentences;
    const first = withoutEcho(sentences[0] ?? "", echo);
    return first ? [first, ...sentences.slice(1)] : sentences.slice(1);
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

  private listen(said = ""): void {
    this.calm();
    this.set({ phase: "listening", heard: said, saying: "" });
    this.ears.start(said);
  }

  private calm(): void {
    if (this.patience) clearTimeout(this.patience);
    this.patience = null;
  }

  /** The partner works and says nothing: after a while it says so, a few times at most. */
  private wait(): void {
    this.calm();
    const fillers = this.parts.fillers?.();
    if (!fillers || this.reminded >= MOST_REMINDERS) return;
    const first = this.quiet && this.reminded === 0;
    this.patience = setTimeout(
      () => {
        this.patience = null;
        if (this.current.phase !== "thinking" || !this.answer || this.answer.done || this.answer.muted) return;
        // Its sentence is being written: saying "one moment" now would be said into the answer.
        if (this.writing) return this.wait();
        this.reminded += 1;
        this.echo = "hold";
        this.voice([pick(first ? fillers.moment : fillers.still, (this.filled += 1))]);
      },
      first ? MOMENT_MS : STILL_MS,
    );
  }

  /** The partner is cut off and the turn is the owner's, beginning with what he said into it. */
  private silence(said = ""): void {
    this.cut = this.current.saying;
    this.mouth.cancel();
    if (this.answer) this.answer = interrupted(this.answer);
    this.listen(said);
  }

  /** Heard while the partner has the turn: nothing, unless it is the owner. */
  private meanwhile(text: string): void {
    const { phase } = this.current;
    if ((phase !== "speaking" && phase !== "thinking") || !this.parts.overhears?.()) return;
    const heard = overheard(text, this.voiced);
    if (heard.owner) this.silence(heard.words);
  }

  /** The ears while the partner has the turn. */
  private yieldTurn(): void {
    if (this.parts.overhears?.()) this.ears.overhear();
    else this.ears.stop();
  }

  /** The owner has begun to speak: the turn is his, and nothing the partner still writes is said over him. */
  private ownerSaid(heard: string): void {
    if (this.current.phase !== "listening") return;
    if (heard.trim() && this.answer && !this.answer.muted) this.answer = interrupted(this.answer);
    this.set({ heard });
  }

  private voice(sentences: string[]): void {
    if (!sentences.length || this.current.phase === "off") return;
    this.calm();
    this.yieldTurn();
    this.set({ phase: "speaking" });
    for (const sentence of sentences) {
      this.voiced += ` ${sentence}`;
      this.mouth.say(sentence, this.parts.partner);
    }
  }

  /** After anything that may have ended the partner's turn: the owner's begins once all of it is said. */
  private settle(): void {
    const { phase } = this.current;
    if (phase === "off" || phase === "listening" || this.mouth.speaking) return;
    if (this.answer?.done) return this.listen();
    this.set({ phase: "thinking", saying: "" });
    if (!this.patience) this.wait();
  }

  private async turn(text: string): Promise<void> {
    const turn = (this.turns += 1);
    // An answer that has not ended is still being written: the partner reads this message at its next step.
    this.stale = this.answer !== null && !this.answer.done;
    this.answer = newAnswer();
    this.voiced = "";
    this.quiet = true;
    this.reminded = 0;
    this.echo = null;
    this.writing = false;
    const spoken: SpokenTurn = this.cut === null ? {} : { cutOff: this.cut };
    this.cut = null;
    this.set({ phase: "thinking", heard: text, saying: "" });
    this.yieldTurn();
    // He cut in and has said what he wants: that it was heard is said at once, the answer takes longer.
    const fillers = spoken.cutOff === undefined ? null : this.parts.fillers?.();
    if (fillers) {
      // That one word is the reaction: "one moment" does not follow it, only "still at it" much later.
      this.reminded = 1;
      this.echo = "ack";
      this.voice([pick(fillers.cutIn, (this.filled += 1))]);
    } else this.wait();
    let sent: SentTo | null = null;
    let failure = "";
    try {
      sent = await this.parts.send(text, spoken);
      if (!sent?.ok) failure = sent?.error ?? sent?.message ?? "Die Nachricht ist nicht angekommen.";
    } catch (error) {
      failure = error instanceof Error ? error.message : "Die Nachricht konnte nicht gesendet werden.";
    }
    if (turn !== this.turns) return;
    if (failure) {
      this.parts.onError(failure);
      this.answer = null;
      this.stale = false;
      if (this.current.phase === "thinking" || this.current.phase === "speaking") {
        this.mouth.cancel();
        this.listen();
      }
      return;
    }
    if (this.answer) this.answer = { ...this.answer, threadId: sent?.threadId ?? null };
    // The partner was not at work after all: there is no step to wait out.
    if (!sent?.busy) this.stale = false;
  }
}
