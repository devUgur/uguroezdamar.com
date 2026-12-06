import type { Ears, Mouth } from "../conversation";
import { STOP_WORDS, wordsOf } from "../echo";
import type { ListenerHandlers } from "../listener";
import type { SpeakerHandlers } from "../speaker";
import { WAKE_MS, type CallAudio, type CallSocket, type VoiceSession } from "./call";
import { endNote, readVoiceMessage, VOICE_FRAME_SAMPLES, VOICE_RATE } from "./protocol";

export interface LineParts {
  audio: () => CallAudio;
  socket: (url: string) => CallSocket;
  /** Asks for a conversation; an `error` says why there is none. */
  session: () => Promise<VoiceSession | { error: string }>;
  /** The line ended though nobody hung up. */
  onLost: (message: string) => void;
  /** Short remarks that may be said in this conversation: the service makes them ahead. */
  prepare?: () => string[];
}

/** The owner spoke into the partner's words and then said no more: after this long, what he said is his turn. */
export const TURN_GRACE_MS = 1_200;
/** Less than this waiting to be played, and the partner has said it all. */
const DRY_SAMPLES = VOICE_RATE / 50;
/** If the loudspeaker never reports that it ran dry, the turn passes on after this long. */
const DRAIN_MS = 2_000;
/** More than this unsent means the network stalls: microphone frames are skipped. */
const MOST_UNSENT_BYTES = 6 * VOICE_FRAME_SAMPLES * 2;

/**
 * `text` from where the owner's own words begin. An utterance the owner spoke into the partner's answer may begin
 * with the partner's voice from the loudspeaker; `said` is what the owner had said when he was first recognised.
 * Where that was only a word to stop the partner, what follows that word is his message, if anything does.
 */
export function since(text: string, said: string): string {
  const raw = text.split(/\s+/u).filter(Boolean);
  const plain = raw.map((word) => wordsOf(word).join(""));
  const first = wordsOf(said).slice(0, 2);
  if (!first.length) {
    const stop = plain.findIndex((word) => STOP_WORDS.has(word));
    return stop < 0 ? raw.join(" ") : raw.slice(stop + 1).join(" ");
  }
  const from = plain.findIndex((word, index) => word === first[0] && (first.length < 2 || plain[index + 1] === first[1]));
  return raw.slice(Math.max(0, from)).join(" ");
}

const join = (before: string, text: string) => [before, text.trim()].filter(Boolean).join(" ");

/**
 * The ears and the voice of a conversation with the agent itself, on the platform's own GPU (ADR 0060, lane B;
 * apps/api/modal/speech_server.py). One socket: the microphone goes up without a pause and comes back as what was
 * understood; the agent's sentences go up as text and come back as a human voice. The conversation itself stays where
 * it is (`Conversation`): this is what it listens and speaks with, in place of the browser's own.
 *
 * Because the service hears the owner while the voice plays, he can speak into it: the voice gets quieter the moment
 * anybody is heard, and is silent as soon as his first words are understood.
 */
export class SpeechLine {
  private audio: CallAudio | null = null;
  private socket: CallSocket | null = null;
  /** Counts the lines: what an earlier one still brings back belongs to nothing. */
  private lines = 0;
  private live = false;
  private waking: { resolve: () => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> } | null = null;

  private listener: ListenerHandlers | null = null;
  private mode: "off" | "turn" | "overhear" = "off";
  /** The utterance being spoken at this moment, as the service counts them. */
  private utterance: number | null = null;
  /** The utterance the owner's turn began in the middle of, and what he had said of it then. */
  private carry: { id: number; said: string } | null = null;
  /** What the owner said before the utterance that is being listened to. */
  private before = "";
  private grace: ReturnType<typeof setTimeout> | null = null;

  private speaker: SpeakerHandlers | null = null;
  private sentences = 0;
  /** Sentences handed over and not sent back in full yet. */
  private readonly pending = new Map<number, string>();
  /** Everything is sent; the loudspeaker still plays the end of it. */
  private draining: ReturnType<typeof setTimeout> | null = null;
  /** Cancellations the service has not answered yet: audio until then is of what was cancelled. */
  private cancelling = 0;

  constructor(private readonly parts: LineParts) {}

  /** Opens microphone, loudspeaker and the service. Has to begin inside a tap or a key press. */
  open(): Promise<void> {
    this.close();
    const line = (this.lines += 1);
    return new Promise<void>((resolve, reject) => {
      this.waking = { resolve, reject, timer: setTimeout(() => this.fail("Die Stimme ist nicht aufgewacht. Bitte noch einmal versuchen."), WAKE_MS) };
      const audio = this.parts.audio();
      this.audio = audio;
      const opened = audio.open({ onFrame: (pcm) => this.frame(line, pcm), onLevel: (_level, waiting) => this.level(line, waiting) });
      void Promise.all([opened, this.parts.session()]).then(
        ([, session]) => {
          if (line !== this.lines) return;
          if ("error" in session) return this.fail(session.error);
          this.connect(line, session);
        },
        (error: unknown) => {
          if (line === this.lines) this.fail(error instanceof Error ? error.message : "Das Gespräch konnte nicht beginnen.");
        },
      );
    });
  }

  close(): void {
    this.lines += 1;
    this.live = false;
    const waking = this.waking;
    this.waking = null;
    if (waking) {
      clearTimeout(waking.timer);
      waking.reject(new Error(""));
    }
    this.hush();
    this.mode = "off";
    this.utterance = null;
    this.carry = null;
    this.before = "";
    this.pending.clear();
    this.cancelling = 0;
    if (this.draining) clearTimeout(this.draining);
    this.draining = null;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      try {
        socket.send(JSON.stringify({ type: "stop" }));
      } catch {
        /* not open yet, or closed already */
      }
      try {
        socket.close();
      } catch {
        /* closed already */
      }
    }
    this.audio?.close();
    this.audio = null;
  }

  ears(handlers: ListenerHandlers): Ears {
    this.listener = handlers;
    return {
      start: (said = "") => {
        this.hush();
        this.mode = "turn";
        if (this.utterance !== null) {
          // He is in the middle of a sentence: all of that sentence is his turn, from his first word on.
          this.carry = { id: this.utterance, said };
          this.before = "";
        } else {
          this.carry = null;
          this.before = said.trim();
          this.wait();
        }
      },
      overhear: () => {
        this.hush();
        this.mode = "overhear";
        this.carry = null;
        this.before = "";
      },
      stop: () => {
        this.hush();
        this.mode = "off";
      },
    };
  }

  mouth(handlers: SpeakerHandlers): Mouth {
    this.speaker = handlers;
    const speaking = () => this.pending.size > 0 || this.draining !== null;
    return {
      get speaking() {
        return speaking();
      },
      // Sound is allowed since the line was opened in a tap.
      unlock: () => undefined,
      say: (text) => {
        if (!this.live || !text.trim()) return;
        const id = (this.sentences += 1);
        if (this.draining) clearTimeout(this.draining);
        this.draining = null;
        this.pending.set(id, text);
        this.tell({ type: "say", id, text });
      },
      cancel: () => {
        const busy = this.pending.size > 0 || this.draining !== null;
        this.pending.clear();
        if (this.draining) clearTimeout(this.draining);
        this.draining = null;
        if (!busy || !this.live) return;
        this.cancelling += 1;
        this.tell({ type: "cancel" });
        this.audio?.clear();
        this.audio?.duck(false);
      },
    };
  }

  private tell(message: Record<string, unknown>): void {
    try {
      this.socket?.send(JSON.stringify(message));
    } catch {
      /* the socket's own close says the rest */
    }
  }

  private hush(): void {
    if (this.grace) clearTimeout(this.grace);
    this.grace = null;
  }

  /** What the owner said into the partner's words is his turn, unless he goes on. */
  private wait(): void {
    this.hush();
    if (this.mode !== "turn" || !this.before) return;
    this.grace = setTimeout(() => this.turn(this.before), TURN_GRACE_MS);
  }

  private turn(text: string): void {
    this.hush();
    this.mode = "off";
    this.carry = null;
    this.before = "";
    this.listener?.onTurn(text);
  }

  /** What the owner said in utterance `id`, with what he said before it. */
  private own(id: number, text: string): string {
    return this.carry?.id === id ? since(text, this.carry.said) : join(this.before, text);
  }

  private fail(message: string): void {
    const waking = this.waking;
    this.waking = null;
    if (waking) clearTimeout(waking.timer);
    this.close();
    if (waking) waking.reject(new Error(message));
    else this.parts.onLost(message);
  }

  private connect(line: number, session: VoiceSession): void {
    let socket: CallSocket;
    try {
      socket = this.parts.socket(session.url);
    } catch {
      return this.fail("Die Stimme ist nicht erreichbar.");
    }
    this.socket = socket;
    socket.onopen = () => socket.send(JSON.stringify({ type: "start", ticket: session.ticket }));
    socket.onmessage = (event) => {
      if (line !== this.lines) return;
      if (typeof event.data === "string") this.told(event.data);
      else if (event.data instanceof ArrayBuffer && this.live && this.cancelling === 0) this.audio?.play(event.data);
    };
    socket.onclose = () => {
      if (line === this.lines) this.fail("Die Verbindung zur Stimme ist abgerissen.");
    };
    socket.onerror = () => {
      if (line === this.lines) this.fail("Die Stimme ist nicht erreichbar.");
    };
  }

  private told(data: string): void {
    const message = readVoiceMessage(data);
    if (!message) return;
    switch (message.type) {
      case "ready": {
        const waking = this.waking;
        this.waking = null;
        if (!waking) return;
        clearTimeout(waking.timer);
        this.live = true;
        const texts = this.parts.prepare?.() ?? [];
        if (texts.length) this.socket?.send(JSON.stringify({ type: "prepare", texts }));
        return waking.resolve();
      }
      case "end": {
        const note = endNote(message.reason);
        return this.fail(note ?? "Das Gespräch wurde beendet.");
      }
      case "speech":
        if (message.on) {
          // Somebody speaks. The owner goes on, so nothing he said is sent yet; and the partner gets quieter at once.
          this.hush();
          if (this.pending.size > 0 || this.draining) this.audio?.duck(true);
        } else {
          this.utterance = null;
          this.audio?.duck(false);
          // Nothing was understood of it: what he said before still is his turn.
          this.wait();
        }
        return;
      case "heard":
        this.utterance = message.id;
        if (this.mode === "turn") this.listener?.onHeard(this.own(message.id, message.text));
        else if (this.mode === "overhear") this.listener?.onOverheard(message.text);
        return;
      case "turn": {
        this.utterance = null;
        if (this.mode === "overhear") return this.listener?.onOverheard(message.text);
        if (this.mode !== "turn") return;
        const text = this.own(message.id, message.text);
        this.carry = null;
        // Only a word to stop the partner: there is nothing to send, the turn stays the owner's.
        if (text.trim()) this.turn(text);
        return;
      }
      case "saying": {
        const text = this.pending.get(message.id);
        if (text !== undefined) this.speaker?.onSaying(text);
        return;
      }
      case "said":
        if (!this.pending.delete(message.id) || this.pending.size > 0) return;
        // All of it is sent; it is said once the loudspeaker has played it.
        this.draining = setTimeout(() => this.drained(), DRAIN_MS);
        return;
      case "cancelled":
        this.cancelling = Math.max(0, this.cancelling - 1);
        return;
      default:
        return;
    }
  }

  private drained(): void {
    if (!this.draining) return;
    clearTimeout(this.draining);
    this.draining = null;
    this.audio?.duck(false);
    this.speaker?.onDrained();
  }

  private frame(line: number, pcm: ArrayBuffer): void {
    if (line !== this.lines || !this.live || !this.socket) return;
    if ((this.socket.bufferedAmount ?? 0) > MOST_UNSENT_BYTES) return;
    try {
      this.socket.send(pcm);
    } catch {
      /* the socket's own close says the rest */
    }
  }

  private level(line: number, waiting: number): void {
    if (line === this.lines && this.draining && waiting < DRY_SAMPLES) this.drained();
  }
}
