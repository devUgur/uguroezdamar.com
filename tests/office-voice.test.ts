import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TalkState } from "../apps/office/src/features/agents/ui/talk/conversation";
import { tailOf, VoiceCall, WAKE_MS, type CallAudio, type CallAudioHandlers, type CallSocket, type VoiceSession } from "../apps/office/src/features/agents/ui/talk/duplex/call";
import { endNote, readVoiceMessage } from "../apps/office/src/features/agents/ui/talk/duplex/protocol";

/**
 * The spoken conversation with a human voice (ADR 0060): one socket to the voice service, the microphone going up and
 * the partner's voice coming down the whole time. Tested here without a browser: the call with a socket and audio of
 * the test's own, the audio thread's code with a worklet scope of the test's own.
 */

describe("what the voice service says", () => {
  it("is read message by message, and anything else is nothing", () => {
    expect(readVoiceMessage('{"type":"status","state":"loading"}')).toEqual({ type: "status", state: "loading" });
    expect(readVoiceMessage('{"type":"status","state":"preparing"}')).toEqual({ type: "status", state: "preparing" });
    expect(readVoiceMessage('{"type":"ready","sampleRate":24000,"frameSamples":3200,"maxSeconds":1800,"voice":"de-2","language":"de"}')).toEqual({ type: "ready", maxSeconds: 1800, voice: "de-2", language: "de" });
    expect(readVoiceMessage('{"type":"text","text":"Hallo "}')).toEqual({ type: "text", text: "Hallo " });
    expect(readVoiceMessage('{"type":"end","reason":"limit","seconds":1800}')).toEqual({ type: "end", reason: "limit", seconds: 1800 });
    for (const garbage of ["", "{", "null", "[]", '{"type":"dance"}', '"text"']) expect(readVoiceMessage(garbage)).toBeNull();
  });

  it("reads what the agent's ears and voice say as well", () => {
    expect(readVoiceMessage('{"type":"speech","on":true}')).toEqual({ type: "speech", on: true });
    expect(readVoiceMessage('{"type":"speech"}')).toEqual({ type: "speech", on: false });
    expect(readVoiceMessage('{"type":"heard","id":3,"text":"Wie weit"}')).toEqual({ type: "heard", id: 3, text: "Wie weit" });
    expect(readVoiceMessage('{"type":"turn","id":3,"text":"Wie weit ist der Build?"}')).toEqual({ type: "turn", id: 3, text: "Wie weit ist der Build?" });
    expect(readVoiceMessage('{"type":"saying","id":7}')).toEqual({ type: "saying", id: 7 });
    expect(readVoiceMessage('{"type":"said","id":7}')).toEqual({ type: "said", id: 7 });
    expect(readVoiceMessage('{"type":"cancelled"}')).toEqual({ type: "cancelled" });
  });

  it("ends without a word when the owner hung up, with a reason otherwise", () => {
    expect(endNote("stop")).toBeNull();
    expect(endNote("daily")).toContain("für heute");
    expect(endNote("busy")).toContain("anderen Gespräch");
    expect(endNote("idle")).toContain("niemand");
    expect(endNote("whatever")).toContain("ausgefallen");
  });

  it("shows the end of what was said, from a word on", () => {
    expect(tailOf("  Hallo   Ugur ")).toBe("Hallo Ugur");
    const long = tailOf(`${"abcdefg ".repeat(60)}Ende`, 40);
    expect(long.endsWith("Ende")).toBe(true);
    expect(long.length).toBeLessThanOrEqual(41);
    // Never half a word at the cut.
    expect(long.startsWith("…abcdefg ")).toBe(true);
  });
});

class FakeSocket implements CallSocket {
  bufferedAmount = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: (string | ArrayBuffer)[] = [];
  closed = false;
  constructor(readonly url: string) {}
  send(data: string | ArrayBuffer) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  say(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

class FakeAudio implements CallAudio {
  handlers: CallAudioHandlers | null = null;
  played: ArrayBuffer[] = [];
  closed = false;
  constructor(private readonly refuse = "") {}
  open(handlers: CallAudioHandlers) {
    this.handlers = handlers;
    return this.refuse ? Promise.reject(new Error(this.refuse)) : Promise.resolve();
  }
  play(pcm: ArrayBuffer) {
    this.played.push(pcm);
  }
  clear() {
    /* the chat lane never cuts the partner off: the model falls silent by itself */
  }
  duck() {
    /* nor does it get quieter */
  }
  close() {
    this.closed = true;
  }
}

function setup(session: VoiceSession | { error: string } = { url: "wss://voice.test/talk", ticket: "v1.a.b" }, audio = new FakeAudio()) {
  const sockets: FakeSocket[] = [];
  const states: TalkState[] = [];
  const errors: string[] = [];
  const call = new VoiceCall({
    audio: () => audio,
    socket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    session: async () => session,
    onChange: (state) => void states.push(state),
    onError: (message) => void errors.push(message),
  });
  /** Until the service says "ready". */
  const connect = async () => {
    call.start();
    await vi.advanceTimersByTimeAsync(0);
    const socket = sockets[0] as FakeSocket;
    socket.onopen?.();
    return socket;
  };
  const ready = async () => {
    const socket = await connect();
    socket.say({ type: "ready", maxSeconds: 1800, voice: "de-1", language: "de" });
    return socket;
  };
  return { call, audio, sockets, states, errors, connect, ready };
}

const frame = () => new ArrayBuffer(6400);

describe("a call with the human voice", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("wakes the voice with the ticket and listens once the service is ready", async () => {
    const { call, audio, states, connect } = setup();
    const socket = await connect();
    expect(call.state.phase).toBe("waking");
    expect(socket.url).toBe("wss://voice.test/talk");
    expect(socket.sent).toEqual([JSON.stringify({ type: "start", ticket: "v1.a.b" })]);

    // The microphone is open already, but nothing of it leaves before the conversation has begun.
    audio.handlers?.onFrame(frame());
    socket.say({ type: "status", state: "loading" });
    socket.say({ type: "status", state: "preparing" });
    expect(call.state.phase).toBe("waking");
    expect(socket.sent).toHaveLength(1);

    socket.say({ type: "ready", maxSeconds: 1800, voice: "de-1", language: "de" });
    expect(call.state.phase).toBe("listening");
    expect(states.map((state) => state.phase)).toEqual(["waking", "listening"]);
  });

  it("sends the microphone up and plays the partner's voice, both the whole time", async () => {
    const { audio, ready } = setup();
    const socket = await ready();
    const mine = frame();
    audio.handlers?.onFrame(mine);
    expect(socket.sent.at(-1)).toBe(mine);
    const theirs = frame();
    socket.onmessage?.({ data: theirs });
    expect(audio.played).toEqual([theirs]);
    // While the partner is heard the microphone still goes up: that is how the owner speaks into it.
    audio.handlers?.onLevel(0.2, 0);
    audio.handlers?.onFrame(frame());
    expect(socket.sent).toHaveLength(3);
  });

  it("shows who speaks from how loud the partner is, and gives the turn back after a short quiet", async () => {
    const { call, audio, ready } = setup();
    await ready();
    audio.handlers?.onLevel(0.001, 0);
    expect(call.state.phase).toBe("listening");
    audio.handlers?.onLevel(0.2, 0);
    expect(call.state.phase).toBe("speaking");
    // A breath between two words is not the end of the sentence.
    vi.advanceTimersByTime(300);
    audio.handlers?.onLevel(0.001, 0);
    expect(call.state.phase).toBe("speaking");
    vi.advanceTimersByTime(400);
    audio.handlers?.onLevel(0.001, 0);
    expect(call.state.phase).toBe("listening");
  });

  it("writes what the partner says as it says it, and begins anew after a pause", async () => {
    const { call, audio, ready } = setup();
    const socket = await ready();
    audio.handlers?.onLevel(0.2, 0);
    socket.say({ type: "text", text: "Hallo " });
    socket.say({ type: "text", text: "Ugur, " });
    expect(call.state.saying).toBe("Hallo Ugur,");
    vi.advanceTimersByTime(700);
    audio.handlers?.onLevel(0.001, 0);
    // Still shown while the owner answers.
    expect(call.state).toMatchObject({ phase: "listening", saying: "Hallo Ugur," });
    vi.advanceTimersByTime(3_000);
    socket.say({ type: "text", text: "Ach so. " });
    expect(call.state.saying).toBe("Ach so.");
  });

  it("skips microphone frames while the network stalls instead of falling behind", async () => {
    const { audio, ready } = setup();
    const socket = await ready();
    socket.bufferedAmount = 1_000_000;
    audio.handlers?.onFrame(frame());
    expect(socket.sent).toHaveLength(1);
    socket.bufferedAmount = 0;
    audio.handlers?.onFrame(frame());
    expect(socket.sent).toHaveLength(2);
  });

  it("hangs up cleanly: tells the service, closes socket, microphone and sound", async () => {
    const { call, audio, errors, ready } = setup();
    const socket = await ready();
    call.stop();
    expect(socket.sent.at(-1)).toBe(JSON.stringify({ type: "stop" }));
    expect(socket.closed).toBe(true);
    expect(audio.closed).toBe(true);
    expect(call.state).toEqual({ phase: "off", heard: "", saying: "" });
    // What the closed socket still brings belongs to nothing.
    socket.onclose?.();
    audio.handlers?.onLevel(0.5, 0);
    expect(errors).toEqual([]);
    expect(call.state.phase).toBe("off");
  });

  it("says why the service ended the conversation, and nothing when it only confirms the hang-up", async () => {
    const limited = setup();
    (await limited.ready()).say({ type: "end", reason: "daily", seconds: 0 });
    expect(limited.call.state.phase).toBe("off");
    expect(limited.errors).toEqual(["Die Gesprächsminuten für heute sind aufgebraucht."]);
    expect(limited.audio.closed).toBe(true);

    const stopped = setup();
    (await stopped.ready()).say({ type: "end", reason: "stop", seconds: 12 });
    expect(stopped.call.state.phase).toBe("off");
    expect(stopped.errors).toEqual([]);
  });

  it("ends with a word when the connection breaks", async () => {
    const { call, audio, errors, ready } = setup();
    const socket = await ready();
    socket.onclose?.();
    expect(call.state.phase).toBe("off");
    expect(audio.closed).toBe(true);
    expect(errors).toEqual(["Die Verbindung zur Stimme ist abgerissen."]);
  });

  it("does not begin without a ticket or without the microphone", async () => {
    const refused = setup({ error: "Die menschliche Stimme ist in dieser Umgebung nicht eingerichtet." });
    refused.call.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(refused.call.state.phase).toBe("off");
    expect(refused.sockets).toHaveLength(0);
    expect(refused.audio.closed).toBe(true);
    expect(refused.errors).toEqual(["Die menschliche Stimme ist in dieser Umgebung nicht eingerichtet."]);

    const mute = setup(undefined, new FakeAudio("Ohne Mikrofon kein Gespräch: Bitte den Zugriff im Browser erlauben."));
    mute.call.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(mute.call.state.phase).toBe("off");
    expect(mute.sockets).toHaveLength(0);
    expect(mute.errors).toEqual(["Ohne Mikrofon kein Gespräch: Bitte den Zugriff im Browser erlauben."]);
  });

  it("gives up on a voice that does not wake", async () => {
    const { call, audio, errors, connect } = setup();
    const socket = await connect();
    socket.say({ type: "status", state: "loading" });
    vi.advanceTimersByTime(WAKE_MS + 1);
    expect(call.state.phase).toBe("off");
    expect(socket.closed).toBe(true);
    expect(audio.closed).toBe(true);
    expect(errors).toEqual(["Die Stimme ist nicht aufgewacht. Bitte noch einmal versuchen."]);
  });

  it("drops a start the owner took back before the ticket came", async () => {
    const { call, sockets, errors } = setup();
    call.start();
    call.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets).toHaveLength(0);
    expect(errors).toEqual([]);
    expect(call.state.phase).toBe("off");
  });
});

/** The audio thread's code, run the way a browser runs it: in a scope with `sampleRate` and `registerProcessor`. */
function worklets(sampleRate: number) {
  const registered: Record<string, new (options?: unknown) => { port: FakePort; process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean }> = {};
  class FakePort {
    posted: { type: string; pcm?: ArrayBuffer; level?: number; waiting?: number; dropped?: number }[] = [];
    onmessage: ((event: { data: unknown }) => void) | null = null;
    postMessage(message: FakePort["posted"][number]) {
      this.posted.push(message);
    }
  }
  class AudioWorkletProcessor {
    port = new FakePort();
  }
  const source = readFileSync(resolve(import.meta.dirname, "../apps/office/public/voice/worklets.js"), "utf8");
  runInNewContext(source, { sampleRate, AudioWorkletProcessor, registerProcessor: (name: string, processor: (typeof registered)[string]) => void (registered[name] = processor), Int16Array, Float32Array, Math });
  return registered;
}

const block = (value: number, length = 128) => [[new Float32Array(length).fill(value)]];
const pcm = (value: number, samples = 3200) => new Int16Array(samples).fill(value).buffer;

describe("the audio thread of a conversation", () => {
  it("cuts the microphone into frames of 3200 samples, 16 bit", () => {
    const Capture = worklets(24_000)["voice-capture"]!;
    const capture = new Capture();
    for (let index = 0; index < 25; index += 1) capture.process(block(0.5), []);
    expect(capture.port.posted).toHaveLength(1);
    const first = capture.port.posted[0]!;
    expect(first.type).toBe("frame");
    const samples = new Int16Array(first.pcm!);
    expect(samples).toHaveLength(3200);
    expect(samples[0]).toBe(16384);
    expect(first.level).toBeCloseTo(0.5, 3);
    // 25 blocks are 3200 samples exactly; the next frame begins empty.
    for (let index = 0; index < 24; index += 1) capture.process(block(2), []);
    expect(capture.port.posted).toHaveLength(1);
    capture.process(block(2), []);
    // Louder than full scale is clipped, not wrapped around.
    expect(new Int16Array(capture.port.posted[1]!.pcm!)[0]).toBe(32767);
  });

  it("cuts shorter frames where it is asked to: the agent's ears hear sooner that somebody speaks", () => {
    const Capture = worklets(24_000)["voice-capture"]!;
    const capture = new Capture({ processorOptions: { frameSamples: 1600 } });
    for (let index = 0; index < 12; index += 1) capture.process(block(0.5), []);
    expect(capture.port.posted).toHaveLength(0);
    capture.process(block(0.5), []);
    expect(capture.port.posted).toHaveLength(1);
    expect(new Int16Array(capture.port.posted[0]!.pcm!)).toHaveLength(1600);
  });

  it("converts a microphone at 48 kHz to the conversation's 24 kHz", () => {
    const Capture = worklets(48_000)["voice-capture"]!;
    const capture = new Capture();
    for (let index = 0; index < 49; index += 1) capture.process(block(0.25), []);
    expect(capture.port.posted).toHaveLength(0);
    capture.process(block(0.25), []);
    expect(capture.port.posted).toHaveLength(1);
    expect(new Int16Array(capture.port.posted[0]!.pcm!).every((sample) => sample === 8192)).toBe(true);
  });

  it("plays only once enough is waiting, so the network's unevenness is not heard", () => {
    const Playout = worklets(24_000)["voice-playout"]!;
    const playout = new Playout({ processorOptions: { startSamples: 6400, mostSamples: 16_000 } });
    const out = () => {
      const output = [[new Float32Array(128)]];
      playout.process([], output);
      return output[0]![0]!;
    };
    playout.port.onmessage?.({ data: { type: "frame", pcm: pcm(16384) } });
    expect(out()[0]).toBe(0);
    playout.port.onmessage?.({ data: { type: "frame", pcm: pcm(16384) } });
    expect(out()[0]).toBeCloseTo(0.5, 3);
    // It tells the page how loud the partner is.
    for (let index = 0; index < 12; index += 1) out();
    const level = playout.port.posted.find((message) => message.type === "level" && (message.level ?? 0) > 0);
    expect(level?.level).toBeGreaterThan(0.3);
  });

  it("falls silent when it ran dry and waits for enough again", () => {
    const Playout = worklets(24_000)["voice-playout"]!;
    const playout = new Playout({ processorOptions: { startSamples: 6400, mostSamples: 16_000 } });
    const out = () => {
      const output = [[new Float32Array(128)]];
      playout.process([], output);
      return output[0]![0]!;
    };
    playout.port.onmessage?.({ data: { type: "frame", pcm: pcm(16384, 6400) } });
    for (let index = 0; index < 50; index += 1) out();
    expect(out().every((sample) => sample === 0)).toBe(true);
    playout.port.onmessage?.({ data: { type: "frame", pcm: pcm(16384) } });
    expect(out()[0]).toBe(0);
    playout.port.onmessage?.({ data: { type: "frame", pcm: pcm(16384) } });
    expect(out()[0]).toBeCloseTo(0.5, 3);
  });

  it("gets quieter and loud again without a jump, and is silent at once when cleared", () => {
    const Playout = worklets(24_000)["voice-playout"]!;
    const playout = new Playout({ processorOptions: { startSamples: 3200, mostSamples: 64_000 } });
    const out = () => {
      const output = [[new Float32Array(128)]];
      playout.process([], output);
      return output[0]![0]!;
    };
    for (let index = 0; index < 6; index += 1) playout.port.onmessage?.({ data: { type: "frame", pcm: pcm(16384) } });
    expect(out()[0]).toBeCloseTo(0.5, 3);
    playout.port.onmessage?.({ data: { type: "gain", value: 0.25 } });
    const falling = out();
    // No click: the first sample is nearly as loud as before, and each one a little quieter.
    expect(falling[0]).toBeGreaterThan(0.49);
    expect(falling[127]).toBeLessThan(falling[0]!);
    for (let index = 0; index < 10; index += 1) out();
    expect(out()[0]).toBeCloseTo(0.125, 3);
    playout.port.onmessage?.({ data: { type: "gain", value: 1 } });
    for (let index = 0; index < 10; index += 1) out();
    expect(out()[0]).toBeCloseTo(0.5, 3);
    playout.port.onmessage?.({ data: { type: "clear" } });
    expect(out().every((sample) => sample === 0)).toBe(true);
  });

  it("drops the oldest audio when too much waits: the conversation stays in the present", () => {
    const Playout = worklets(24_000)["voice-playout"]!;
    const playout = new Playout({ processorOptions: { startSamples: 6400, mostSamples: 16_000 } });
    for (let index = 0; index < 5; index += 1) playout.port.onmessage?.({ data: { type: "frame", pcm: pcm(index < 4 ? 8192 : 16384) } });
    playout.port.onmessage?.({ data: { type: "frame", pcm: pcm(16384) } });
    for (let index = 0; index < 10; index += 1) playout.process([], [[new Float32Array(128)]]);
    const report = playout.port.posted.at(-1)!;
    expect(report.dropped).toBe(12_800);
    expect(report.waiting).toBeLessThan(6400);
  });

  it("plays at a loudspeaker rate of 48 kHz without changing the pitch", () => {
    const Playout = worklets(48_000)["voice-playout"]!;
    const playout = new Playout({ processorOptions: { startSamples: 6400, mostSamples: 16_000 } });
    playout.port.onmessage?.({ data: { type: "frame", pcm: pcm(16384, 6400) } });
    let played = 0;
    for (let index = 0; index < 200; index += 1) {
      const output = [[new Float32Array(128)]];
      playout.process([], output);
      played += output[0]![0]!.filter((sample) => sample !== 0).length;
    }
    // 6400 samples at 24 kHz are twice as many at 48 kHz.
    expect(played).toBeGreaterThan(12_700);
    expect(played).toBeLessThanOrEqual(12_800);
  });
});
