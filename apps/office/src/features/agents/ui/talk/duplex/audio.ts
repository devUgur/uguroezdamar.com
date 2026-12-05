import type { CallAudio, CallAudioHandlers } from "./call";
import { VOICE_FRAME_SAMPLES, VOICE_RATE } from "./protocol";

/** The audio thread's code: plain JavaScript from the app's public folder, because a worklet has no bundler. */
const WORKLETS = "/voice/worklets.js";

type ContextClass = typeof AudioContext;

function contextClass(): ContextClass | null {
  if (typeof window === "undefined") return null;
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: ContextClass }).webkitAudioContext ?? null;
}

function refusal(error: unknown): Error {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return new Error("Ohne Mikrofon kein Gespräch: Bitte den Zugriff im Browser erlauben.");
  if (name === "NotFoundError" || name === "OverconstrainedError") return new Error("Kein Mikrofon gefunden.");
  if (name === "NotReadableError") return new Error("Das Mikrofon ist von einer anderen Anwendung belegt.");
  return new Error("Mikrofon oder Ton konnten nicht geöffnet werden.");
}

/**
 * Microphone and loudspeaker of a spoken conversation in the browser. The microphone runs through the browser's echo
 * cancellation, so the partner does not hear itself over the loudspeaker; that is what lets both sides speak at once
 * without a headset. Capture and playout live in one AudioContext at 24 kHz and share its clock, so they never drift
 * apart.
 */
export interface AudioTuning {
  /** Samples in a microphone frame; shorter frames tell sooner that the owner speaks. */
  frameSamples?: number;
  /** Playing begins once this much waits, and more than `mostSamples` waiting is dropped as lag. */
  startSamples?: number;
  mostSamples?: number;
}

/** How loud the partner stays while somebody may be speaking into it. */
const DUCKED = 0.25;

export class BrowserAudio implements CallAudio {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private playout: AudioWorkletNode | null = null;
  private closed = false;

  constructor(private readonly tuning: AudioTuning = {}) {}

  static supported(): boolean {
    return (
      contextClass() !== null &&
      typeof AudioWorkletNode !== "undefined" &&
      typeof WebSocket !== "undefined" &&
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function"
    );
  }

  async open(handlers: CallAudioHandlers): Promise<void> {
    const Context = contextClass();
    if (!Context) throw new Error("Dieser Browser kann kein Gespräch führen.");
    let context: AudioContext;
    try {
      context = new Context({ sampleRate: VOICE_RATE, latencyHint: "interactive" });
    } catch {
      // A browser that insists on its own rate: the worklets convert.
      context = new Context({ latencyHint: "interactive" });
    }
    this.context = context;
    // Still inside the tap that began the conversation: sound is allowed from here on.
    void context.resume();
    let stream: MediaStream;
    try {
      [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }),
        context.audioWorklet.addModule(WORKLETS),
      ]);
    } catch (error) {
      this.close();
      throw refusal(error);
    }
    if (this.closed) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    this.stream = stream;
    const capture = new AudioWorkletNode(context, "voice-capture", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { frameSamples: this.tuning.frameSamples ?? VOICE_FRAME_SAMPLES },
    });
    capture.port.onmessage = (event: MessageEvent<{ type: string; pcm: ArrayBuffer }>) => {
      if (event.data.type === "frame") handlers.onFrame(event.data.pcm);
    };
    context.createMediaStreamSource(stream).connect(capture);
    // Its output is silence; connected, so every browser keeps the node running.
    capture.connect(context.destination);
    const playout = new AudioWorkletNode(context, "voice-playout", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { startSamples: this.tuning.startSamples ?? 2 * VOICE_FRAME_SAMPLES, mostSamples: this.tuning.mostSamples ?? 5 * VOICE_FRAME_SAMPLES },
    });
    playout.port.onmessage = (event: MessageEvent<{ type: string; level: number; waiting: number }>) => {
      if (event.data.type === "level") handlers.onLevel(event.data.level, event.data.waiting);
    };
    playout.connect(context.destination);
    this.playout = playout;
  }

  play(pcm: ArrayBuffer): void {
    this.playout?.port.postMessage({ type: "frame", pcm }, [pcm]);
  }

  clear(): void {
    this.playout?.port.postMessage({ type: "clear" });
  }

  duck(on: boolean): void {
    this.playout?.port.postMessage({ type: "gain", value: on ? DUCKED : 1 });
  }

  close(): void {
    this.closed = true;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.playout = null;
    const context = this.context;
    this.context = null;
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
  }
}
