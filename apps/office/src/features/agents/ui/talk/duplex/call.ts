import { SILENT, type TalkState } from "../conversation";
import { endNote, readVoiceMessage, VOICE_FRAME_SAMPLES } from "./protocol";

/** Where the conversation takes place and what lets the owner in (the agent API signs the ticket). */
export interface VoiceSession {
  url: string;
  ticket: string;
}

export interface CallSocket {
  readonly bufferedAmount?: number;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send: (data: string | ArrayBuffer) => void;
  close: () => void;
}

export interface CallAudioHandlers {
  /** One frame of the microphone: 3200 samples, 16 bit, 24 kHz. */
  onFrame: (pcm: ArrayBuffer) => void;
  /** How loud the partner is at this moment (RMS of what is being played), and how many samples wait to be played. */
  onLevel: (level: number, waiting: number) => void;
}

/** Microphone and loudspeaker of the conversation. */
export interface CallAudio {
  /** Has to begin inside a tap or a key press: browsers give the microphone and sound only then. */
  open: (handlers: CallAudioHandlers) => Promise<void>;
  play: (pcm: ArrayBuffer) => void;
  /** Silence at once: what waits to be played is dropped. */
  clear: () => void;
  /** Quieter while somebody may be speaking into it, and back. */
  duck: (on: boolean) => void;
  close: () => void;
}

export interface CallParts {
  audio: () => CallAudio;
  socket: (url: string) => CallSocket;
  /** Asks for a conversation; an `error` says why there is none. */
  session: () => Promise<VoiceSession | { error: string }>;
  onChange: (state: TalkState) => void;
  onError: (message: string) => void;
}

/** A cold start of the voice takes up to a minute; after this it is given up. */
export const WAKE_MS = 150_000;
/** Louder than this, the partner speaks. */
const SPEAKING_LEVEL = 0.012;
/** This long quiet, and the partner has stopped speaking. */
const QUIET_MS = 600;
/** After this long a pause, what the partner says next is a new thought on the screen. */
const FRESH_MS = 2_500;
const SAYING_CHARS = 160;
/** More than this unsent means the network stalls: microphone frames are skipped, the conversation stays in the present. */
const MOST_UNSENT_BYTES = 6 * VOICE_FRAME_SAMPLES * 2;

/** The end of what was said, from a word on: what fits where the conversation is shown. */
export function tailOf(text: string, most = SAYING_CHARS): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= most) return flat;
  const cut = flat.slice(flat.length - most);
  const space = cut.indexOf(" ");
  return `…${space >= 0 && space < 24 ? cut.slice(space + 1) : cut}`;
}

/**
 * One spoken conversation with a human voice (ADR 0060): microphone and loudspeaker stay open the whole time, both
 * sides can speak at once. The partner is a speech model that hears the owner while it talks and falls silent by
 * itself, so there is no turn to take here: this only connects the two, shows who is speaking and hangs up cleanly.
 */
export class VoiceCall {
  private current: TalkState = SILENT;
  private audio: CallAudio | null = null;
  private socket: CallSocket | null = null;
  /** Counts conversations: what an earlier one still brings back belongs to nothing. */
  private calls = 0;
  private live = false;
  private wake: ReturnType<typeof setTimeout> | null = null;
  private said = "";
  private loudAt = 0;
  private quietSince = 0;

  constructor(private readonly parts: CallParts) {}

  get state(): TalkState {
    return this.current;
  }

  /** Has to be called from a tap or a key. */
  start(): void {
    if (this.current.phase !== "off") return;
    const call = (this.calls += 1);
    this.said = "";
    this.live = false;
    this.set({ phase: "waking", heard: "", saying: "" });
    this.wake = setTimeout(() => this.fail("Die Stimme ist nicht aufgewacht. Bitte noch einmal versuchen."), WAKE_MS);
    const audio = this.parts.audio();
    this.audio = audio;
    const opened = audio.open({ onFrame: (pcm) => this.heard(call, pcm), onLevel: (level) => this.level(call, level) });
    void Promise.all([opened, this.parts.session()]).then(
      ([, session]) => {
        if (call !== this.calls) return;
        if ("error" in session) return this.fail(session.error);
        this.connect(call, session);
      },
      (error: unknown) => {
        if (call === this.calls) this.fail(error instanceof Error ? error.message : "Das Gespräch konnte nicht beginnen.");
      },
    );
  }

  stop(): void {
    if (this.current.phase === "off") return;
    try {
      this.socket?.send(JSON.stringify({ type: "stop" }));
    } catch {
      /* not open yet, or closed already */
    }
    this.finish();
  }

  private set(change: Partial<TalkState>): void {
    const next = { ...this.current, ...change };
    if (next.phase === this.current.phase && next.heard === this.current.heard && next.saying === this.current.saying) return;
    this.current = next;
    this.parts.onChange(next);
  }

  private finish(): void {
    this.calls += 1;
    this.live = false;
    if (this.wake) clearTimeout(this.wake);
    this.wake = null;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      try {
        socket.close();
      } catch {
        /* closed already */
      }
    }
    this.audio?.close();
    this.audio = null;
    this.set(SILENT);
  }

  private fail(message: string): void {
    if (this.current.phase === "off") return;
    this.finish();
    this.parts.onError(message);
  }

  private connect(call: number, session: VoiceSession): void {
    let socket: CallSocket;
    try {
      socket = this.parts.socket(session.url);
    } catch {
      return this.fail("Die Stimme ist nicht erreichbar.");
    }
    this.socket = socket;
    socket.onopen = () => socket.send(JSON.stringify({ type: "start", ticket: session.ticket }));
    socket.onmessage = (event) => {
      if (call !== this.calls) return;
      if (typeof event.data === "string") this.told(event.data);
      else if (event.data instanceof ArrayBuffer && this.live) this.audio?.play(event.data);
    };
    socket.onclose = () => {
      if (call === this.calls) this.fail("Die Verbindung zur Stimme ist abgerissen.");
    };
    socket.onerror = () => {
      if (call === this.calls) this.fail("Die Stimme ist nicht erreichbar.");
    };
  }

  private told(data: string): void {
    const message = readVoiceMessage(data);
    if (!message) return;
    if (message.type === "ready") {
      if (this.wake) clearTimeout(this.wake);
      this.wake = null;
      this.live = true;
      this.quietSince = Date.now();
      this.set({ phase: "listening" });
    } else if (message.type === "text" && this.live) {
      // After a pause the partner begins anew; within a thought the words run on.
      if (this.current.phase === "listening" && Date.now() - this.quietSince > FRESH_MS) this.said = "";
      this.said += message.text;
      this.set({ saying: tailOf(this.said) });
    } else if (message.type === "end") {
      const note = endNote(message.reason);
      if (note) this.fail(note);
      else this.finish();
    }
  }

  private heard(call: number, pcm: ArrayBuffer): void {
    if (call !== this.calls || !this.live || !this.socket) return;
    if ((this.socket.bufferedAmount ?? 0) > MOST_UNSENT_BYTES) return;
    try {
      this.socket.send(pcm);
    } catch {
      /* the socket's own close says the rest */
    }
  }

  private level(call: number, level: number): void {
    if (call !== this.calls || !this.live) return;
    const now = Date.now();
    if (level > SPEAKING_LEVEL) {
      this.loudAt = now;
      this.set({ phase: "speaking" });
    } else if (this.current.phase === "speaking" && now - this.loudAt > QUIET_MS) {
      this.quietSince = now;
      this.set({ phase: "listening" });
    }
  }
}
