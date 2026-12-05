import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Conversation, type TalkState } from "../apps/office/src/features/agents/ui/talk/conversation";
import { WAKE_MS, type CallAudio, type CallAudioHandlers, type CallSocket, type VoiceSession } from "../apps/office/src/features/agents/ui/talk/duplex/call";
import { since, SpeechLine, TURN_GRACE_MS } from "../apps/office/src/features/agents/ui/talk/duplex/line";
import type { ListenerHandlers } from "../apps/office/src/features/agents/ui/talk/listener";
import type { SpeakerHandlers } from "../apps/office/src/features/agents/ui/talk/speaker";

/**
 * The agent itself in a human voice (ADR 0060, lane B): the conversation stays the one that takes turns and sends
 * messages; its ears and its mouth are one socket to the speech service (apps/api/modal/speech_server.py). Tested here
 * without a browser and without a GPU: with a socket and audio of the test's own, saying what the service says.
 */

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
  /** The service says this. */
  say(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  /** What was told to the service, without the microphone. */
  get told(): Record<string, unknown>[] {
    return this.sent.flatMap((data) => (typeof data === "string" ? [JSON.parse(data) as Record<string, unknown>] : []));
  }
  get frames(): number {
    return this.sent.filter((data) => typeof data !== "string").length;
  }
}

class FakeAudio implements CallAudio {
  handlers: CallAudioHandlers | null = null;
  played: ArrayBuffer[] = [];
  cleared = 0;
  ducked: boolean[] = [];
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
    this.cleared += 1;
  }
  duck(on: boolean) {
    this.ducked.push(on);
  }
  close() {
    this.closed = true;
  }
}

const SESSION: VoiceSession = { url: "wss://speech.test/talk", ticket: "v1.a.b" };
const READY = { type: "ready", sampleRate: 24000, maxSeconds: 1800, voice: "de-1", language: "de", lane: "agent" };
const pcm = (samples = 1600) => new ArrayBuffer(samples * 2);

function wired(session: VoiceSession | { error: string } = SESSION, refuse = "") {
  const sockets: FakeSocket[] = [];
  const audios: FakeAudio[] = [];
  const lost: string[] = [];
  const line = new SpeechLine({
    audio: () => {
      const audio = new FakeAudio(refuse);
      audios.push(audio);
      return audio;
    },
    socket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    session: async () => session,
    onLost: (message) => void lost.push(message),
  });
  const heard: string[] = [];
  const turns: string[] = [];
  const over: string[] = [];
  const saying: string[] = [];
  let drained = 0;
  const ears = line.ears({ onHeard: (text) => void heard.push(text), onTurn: (text) => void turns.push(text), onOverheard: (text) => void over.push(text), onError: () => undefined });
  const mouth = line.mouth({ onSaying: (text) => void saying.push(text), onDrained: () => void (drained += 1) });
  /** Until the service says "ready". */
  const open = async () => {
    const opening = line.open();
    await vi.advanceTimersByTimeAsync(0);
    const socket = sockets.at(-1) as FakeSocket;
    socket.onopen?.();
    socket.say(READY);
    await opening;
    return { socket, audio: audios.at(-1) as FakeAudio };
  };
  return { line, sockets, audios, lost, heard, turns, over, saying, ears, mouth, open, drained: () => drained };
}

describe("where the owner's own words begin", () => {
  it("is his first words, after whatever the loudspeaker said into the same sentence", () => {
    expect(since("Der Build ist grün. Warte mal, ich wollte noch etwas", "warte mal")).toBe("Warte mal, ich wollte noch etwas");
    expect(since("Warte mal, ich wollte noch etwas", "Warte mal")).toBe("Warte mal, ich wollte noch etwas");
    // One word is enough to find the place.
    expect(since("ist grün nein das meine ich nicht", "nein")).toBe("nein das meine ich nicht");
  });

  it("is what follows the word that stopped the partner, if anything does", () => {
    expect(since("ist grün stopp", "")).toBe("");
    expect(since("ist grün. Stopp! Und jetzt der Deploy", "")).toBe("Und jetzt der Deploy");
  });

  it("is everything where the place cannot be found: nothing he said is lost", () => {
    expect(since("Was ist mit dem Deploy", "")).toBe("Was ist mit dem Deploy");
    expect(since("Hallo zusammen", "ganz anders")).toBe("Hallo zusammen");
  });
});

describe("the line to the speech service", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("opens with the ticket and is open once the service is ready", async () => {
    const { line, sockets, audios } = wired();
    let open = false;
    const opening = line.open().then(() => void (open = true));
    await vi.advanceTimersByTimeAsync(0);
    const socket = sockets[0] as FakeSocket;
    socket.onopen?.();
    expect(socket.url).toBe("wss://speech.test/talk");
    expect(socket.told).toEqual([{ type: "start", ticket: "v1.a.b" }]);
    // The microphone is open already, but nothing of it leaves before the service listens.
    audios[0]?.handlers?.onFrame(pcm());
    socket.say({ type: "status", state: "loading" });
    await vi.advanceTimersByTimeAsync(0);
    expect(open).toBe(false);
    expect(socket.frames).toBe(0);

    socket.say(READY);
    await opening;
    expect(open).toBe(true);
    audios[0]?.handlers?.onFrame(pcm());
    audios[0]?.handlers?.onFrame(pcm(800));
    expect(socket.frames).toBe(2);
  });

  it("hands the service the short remarks of the conversation as soon as it listens, to be made ahead", async () => {
    const sockets: FakeSocket[] = [];
    const line = new SpeechLine({
      audio: () => new FakeAudio(""),
      socket: (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      session: async () => SESSION,
      onLost: () => undefined,
      prepare: () => ["Okay.", "Einen Moment."],
    });
    const opening = line.open();
    await vi.advanceTimersByTimeAsync(0);
    const socket = sockets[0] as FakeSocket;
    socket.onopen?.();
    expect(socket.told).toHaveLength(1);
    socket.say(READY);
    await opening;
    expect(socket.told.at(-1)).toEqual({ type: "prepare", texts: ["Okay.", "Einen Moment."] });
  });

  it("says why it did not open: no ticket, no microphone, a service that never wakes or is taken", async () => {
    const refused = wired({ error: "Die menschliche Stimme ist in dieser Umgebung nicht eingerichtet." });
    const first = refused.line.open().catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(0);
    expect(await first).toBe("Die menschliche Stimme ist in dieser Umgebung nicht eingerichtet.");
    expect(refused.sockets).toHaveLength(0);
    expect(refused.audios[0]?.closed).toBe(true);

    const mute = wired(SESSION, "Ohne Mikrofon kein Gespräch: Bitte den Zugriff im Browser erlauben.");
    const second = mute.line.open().catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(0);
    expect(await second).toBe("Ohne Mikrofon kein Gespräch: Bitte den Zugriff im Browser erlauben.");
    expect(mute.sockets).toHaveLength(0);

    const asleep = wired();
    const third = asleep.line.open().catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(WAKE_MS + 1);
    expect(await third).toBe("Die Stimme ist nicht aufgewacht. Bitte noch einmal versuchen.");
    expect(asleep.sockets[0]?.closed).toBe(true);

    const taken = wired();
    const fourth = taken.line.open().catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(0);
    taken.sockets[0]?.onopen?.();
    taken.sockets[0]?.say({ type: "end", reason: "busy", seconds: 0 });
    expect(await fourth).toContain("anderen Gespräch");
    // Nobody lost a line that never was one.
    expect(taken.lost).toEqual([]);
  });

  it("hears the owner's turn: what is understood so far, then all of it after a pause", async () => {
    const { ears, heard, turns, over, open } = wired();
    const { socket } = await open();
    // Nobody listens yet: the conversation has not given anybody the turn.
    socket.say({ type: "heard", id: 1, text: "Hallo" });
    socket.say({ type: "turn", id: 1, text: "Hallo." });
    expect([heard, turns, over]).toEqual([[], [], []]);

    ears.start();
    socket.say({ type: "speech", on: true });
    socket.say({ type: "heard", id: 2, text: "Wie weit" });
    socket.say({ type: "heard", id: 2, text: "Wie weit ist der" });
    socket.say({ type: "turn", id: 2, text: "Wie weit ist der Build?" });
    expect(heard).toEqual(["Wie weit", "Wie weit ist der"]);
    expect(turns).toEqual(["Wie weit ist der Build?"]);
    // The turn is over: what comes now is not a second message.
    socket.say({ type: "turn", id: 3, text: "Und noch etwas." });
    expect(turns).toHaveLength(1);
  });

  it("passes on what is heard while the partner has the turn, and makes no turn of it", async () => {
    const { ears, heard, turns, over, open } = wired();
    const { socket } = await open();
    ears.overhear();
    socket.say({ type: "heard", id: 1, text: "er ist" });
    socket.say({ type: "turn", id: 1, text: "Er ist grün." });
    expect(over).toEqual(["er ist", "Er ist grün."]);
    expect([heard, turns]).toEqual([[], []]);
    ears.stop();
    socket.say({ type: "heard", id: 2, text: "noch etwas" });
    expect(over).toHaveLength(2);
  });

  it("says a sentence in the service's voice and is done once the loudspeaker played it", async () => {
    const { mouth, saying, drained, open } = wired();
    const { socket, audio } = await open();
    mouth.say("Er ist grün.", "chef");
    mouth.say("Der Deploy läuft.", "chef");
    expect(socket.told.slice(1)).toEqual([
      { type: "say", id: 1, text: "Er ist grün." },
      { type: "say", id: 2, text: "Der Deploy läuft." },
    ]);
    expect(mouth.speaking).toBe(true);

    socket.say({ type: "saying", id: 1 });
    expect(saying).toEqual(["Er ist grün."]);
    const voice = pcm(2400);
    socket.onmessage?.({ data: voice });
    expect(audio.played).toEqual([voice]);
    socket.say({ type: "said", id: 1 });
    socket.say({ type: "saying", id: 2 });
    socket.say({ type: "said", id: 2 });
    expect(saying).toEqual(["Er ist grün.", "Der Deploy läuft."]);

    // All of it is sent, but half a second of it still waits to be played.
    audio.handlers?.onLevel(0.2, 12_000);
    expect(drained()).toBe(0);
    expect(mouth.speaking).toBe(true);
    audio.handlers?.onLevel(0, 0);
    expect(drained()).toBe(1);
    expect(mouth.speaking).toBe(false);
  });

  it("passes the turn on even where the loudspeaker never says that it ran dry", async () => {
    const { mouth, drained, open } = wired();
    const { socket } = await open();
    mouth.say("Kurz.", "chef");
    socket.say({ type: "said", id: 1 });
    vi.advanceTimersByTime(1_900);
    expect(drained()).toBe(0);
    vi.advanceTimersByTime(200);
    expect(drained()).toBe(1);
  });

  it("is silent at once when cut off: tells the service, empties the loudspeaker, drops what still arrives", async () => {
    const { mouth, drained, open } = wired();
    const { socket, audio } = await open();
    mouth.say("Ein langer Satz, der nie zu Ende gesagt wird.", "chef");
    socket.say({ type: "saying", id: 1 });
    socket.onmessage?.({ data: pcm(2400) });
    mouth.cancel();
    expect(socket.told.at(-1)).toEqual({ type: "cancel" });
    expect(audio.cleared).toBe(1);
    expect(mouth.speaking).toBe(false);
    // On its way when the owner cut in: the end of a sentence nobody wants to hear.
    socket.onmessage?.({ data: pcm(2400) });
    socket.say({ type: "said", id: 1 });
    expect(audio.played).toHaveLength(1);
    socket.say({ type: "cancelled" });
    mouth.say("Was denn?", "chef");
    socket.onmessage?.({ data: pcm(2400) });
    expect(audio.played).toHaveLength(2);
    expect(drained()).toBe(0);
    // Cutting off somebody who is silent says nothing to the service.
    const before = socket.told.length;
    socket.say({ type: "said", id: 2 });
    audio.handlers?.onLevel(0, 0);
    mouth.cancel();
    expect(socket.told).toHaveLength(before);
  });

  it("gets quieter the moment somebody is heard while it speaks, and loud again when it was nothing", async () => {
    const { mouth, open } = wired();
    const { socket, audio } = await open();
    // Nobody speaks: the owner's voice changes nothing at the loudspeaker.
    socket.say({ type: "speech", on: true });
    expect(audio.ducked).toEqual([]);
    socket.say({ type: "speech", on: false });
    audio.ducked.length = 0;

    mouth.say("Er ist grün.", "chef");
    socket.say({ type: "speech", on: true });
    expect(audio.ducked).toEqual([true]);
    socket.say({ type: "speech", on: false });
    expect(audio.ducked).toEqual([true, false]);
  });

  it("takes the sentence the owner cut in with as his turn, from his first word on", async () => {
    const { ears, heard, turns, over, open } = wired();
    const { socket } = await open();
    ears.overhear();
    socket.say({ type: "speech", on: true });
    // The microphone heard the loudspeaker first, then the owner: one utterance for the service.
    socket.say({ type: "heard", id: 4, text: "ist grün warte mal ich wollte" });
    expect(over).toEqual(["ist grün warte mal ich wollte"]);
    // The conversation saw that it is the owner and gives him the turn, with what he said so far.
    ears.start("warte mal ich wollte");
    socket.say({ type: "heard", id: 4, text: "ist grün warte mal ich wollte noch etwas" });
    expect(heard).toEqual(["warte mal ich wollte noch etwas"]);
    socket.say({ type: "turn", id: 4, text: "Ist grün. Warte mal, ich wollte noch etwas fragen." });
    expect(turns).toEqual(["Warte mal, ich wollte noch etwas fragen."]);
  });

  it("sends nothing when the owner only told the partner to stop, and hears what he says next", async () => {
    const { ears, turns, open } = wired();
    const { socket } = await open();
    ears.overhear();
    socket.say({ type: "heard", id: 4, text: "ist grün stopp" });
    ears.start("");
    socket.say({ type: "turn", id: 4, text: "Ist grün. Stopp!" });
    expect(turns).toEqual([]);
    vi.advanceTimersByTime(TURN_GRACE_MS * 2);
    expect(turns).toEqual([]);
    socket.say({ type: "speech", on: true });
    socket.say({ type: "turn", id: 5, text: "Was ist mit dem Deploy?" });
    expect(turns).toEqual(["Was ist mit dem Deploy?"]);
  });

  it("waits a moment for more after words spoken into the partner's, then sends them", async () => {
    const quiet = wired();
    const first = await quiet.open();
    // The utterance had ended when the conversation saw that it was the owner.
    quiet.ears.start("Nein, den anderen.");
    vi.advanceTimersByTime(TURN_GRACE_MS - 1);
    expect(quiet.turns).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(quiet.turns).toEqual(["Nein, den anderen."]);
    first.socket.say({ type: "turn", id: 9, text: "Zu spät." });
    expect(quiet.turns).toHaveLength(1);

    const more = wired();
    const second = await more.open();
    more.ears.start("Nein, den anderen.");
    vi.advanceTimersByTime(TURN_GRACE_MS / 2);
    second.socket.say({ type: "speech", on: true });
    vi.advanceTimersByTime(TURN_GRACE_MS * 3);
    expect(more.turns).toEqual([]);
    second.socket.say({ type: "heard", id: 6, text: "Den vom" });
    expect(more.heard).toEqual(["Nein, den anderen. Den vom"]);
    second.socket.say({ type: "turn", id: 6, text: "Den vom Office." });
    expect(more.turns).toEqual(["Nein, den anderen. Den vom Office."]);

    // A cough: speech began and nothing was understood. What he said before still is his turn.
    const cough = wired();
    const third = await cough.open();
    cough.ears.start("Nein, den anderen.");
    third.socket.say({ type: "speech", on: true });
    third.socket.say({ type: "speech", on: false });
    vi.advanceTimersByTime(TURN_GRACE_MS);
    expect(cough.turns).toEqual(["Nein, den anderen."]);
  });

  it("skips microphone frames while the network stalls instead of falling behind", async () => {
    const { open } = wired();
    const { socket, audio } = await open();
    socket.bufferedAmount = 1_000_000;
    audio.handlers?.onFrame(pcm());
    expect(socket.frames).toBe(0);
    socket.bufferedAmount = 0;
    audio.handlers?.onFrame(pcm());
    expect(socket.frames).toBe(1);
  });

  it("says that the line is lost when it breaks or the service ends it", async () => {
    const broken = wired();
    const first = await broken.open();
    first.socket.onclose?.();
    expect(broken.lost).toEqual(["Die Verbindung zur Stimme ist abgerissen."]);
    expect(first.audio.closed).toBe(true);

    const limited = wired();
    const second = await limited.open();
    second.socket.say({ type: "end", reason: "daily", seconds: 3600 });
    expect(limited.lost).toEqual(["Die Gesprächsminuten für heute sind aufgebraucht."]);
    expect(second.socket.closed).toBe(true);
  });

  it("hangs up cleanly and can be opened again", async () => {
    const { line, lost, mouth, sockets, open } = wired();
    const first = await open();
    mouth.say("Mitten im Satz.", "chef");
    line.close();
    expect(first.socket.told.at(-1)).toEqual({ type: "stop" });
    expect(first.socket.closed).toBe(true);
    expect(first.audio.closed).toBe(true);
    expect(mouth.speaking).toBe(false);
    // What the closed socket still brings belongs to nothing.
    first.socket.onclose?.();
    expect(lost).toEqual([]);

    const second = await open();
    expect(sockets).toHaveLength(2);
    mouth.say("Da bin ich wieder.", "chef");
    expect(second.socket.told.at(-1)).toMatchObject({ type: "say", text: "Da bin ich wieder." });
  });
});

/** A conversation whose ears and mouth are the line: what the owner has in the office. */
function conversing(session: VoiceSession | { error: string } = SESSION) {
  const sockets: FakeSocket[] = [];
  const audio = new FakeAudio();
  const sent: string[] = [];
  const errors: string[] = [];
  const states: TalkState[] = [];
  const holder: { conversation: Conversation | null } = { conversation: null };
  const line = new SpeechLine({
    audio: () => audio,
    socket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    session: async () => session,
    onLost: (message) => {
      holder.conversation?.stop();
      errors.push(message);
    },
  });
  const conversation = new Conversation({
    partner: "chef",
    ears: (handlers: ListenerHandlers) => line.ears(handlers),
    mouth: (handlers: SpeakerHandlers) => line.mouth(handlers),
    wake: () => line.open(),
    rest: () => line.close(),
    send: async (text) => {
      sent.push(text);
      return { to: "chef", ok: true, threadId: "t1" };
    },
    onError: (message) => void errors.push(message),
    onChange: (state) => void states.push(state),
    overhears: () => true,
  });
  holder.conversation = conversation;
  const begin = async () => {
    conversation.start();
    await vi.advanceTimersByTimeAsync(0);
    const socket = sockets[0] as FakeSocket;
    socket.onopen?.();
    socket.say(READY);
    await vi.advanceTimersByTimeAsync(0);
    return socket;
  };
  return { conversation, audio, sockets, sent, errors, states, begin };
}

describe("a conversation with the agent in a human voice", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("wakes the voice first and listens once it is there", async () => {
    const { conversation, sockets, states } = conversing();
    conversation.start();
    expect(conversation.state.phase).toBe("waking");
    await vi.advanceTimersByTimeAsync(0);
    const socket = sockets[0] as FakeSocket;
    socket.onopen?.();
    socket.say({ type: "status", state: "loading" });
    await vi.advanceTimersByTimeAsync(0);
    expect(conversation.state.phase).toBe("waking");
    socket.say(READY);
    await vi.advanceTimersByTimeAsync(0);
    expect(states.map((state) => state.phase)).toEqual(["waking", "listening"]);
  });

  it("ends with the reason where the voice does not come", async () => {
    const { conversation, errors, audio } = conversing({ error: "Die menschliche Stimme ist in dieser Umgebung nicht eingerichtet." });
    conversation.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(conversation.state.phase).toBe("off");
    expect(errors).toEqual(["Die menschliche Stimme ist in dieser Umgebung nicht eingerichtet."]);
    expect(audio.closed).toBe(true);
  });

  it("says nothing when the owner takes the start back while the voice wakes", async () => {
    const { conversation, errors, sockets } = conversing();
    conversation.start();
    await vi.advanceTimersByTimeAsync(0);
    conversation.stop();
    await vi.advanceTimersByTimeAsync(WAKE_MS + 1);
    expect(conversation.state.phase).toBe("off");
    expect(errors).toEqual([]);
    expect(sockets[0]?.closed).toBe(true);
  });

  it("goes a whole turn: heard, sent as a message, answered aloud, and the owner's turn again", async () => {
    const { conversation, audio, sent, begin } = conversing();
    const socket = await begin();
    socket.say({ type: "speech", on: true });
    socket.say({ type: "heard", id: 1, text: "Wie weit ist" });
    expect(conversation.state).toMatchObject({ phase: "listening", heard: "Wie weit ist" });
    socket.say({ type: "speech", on: false });
    socket.say({ type: "turn", id: 1, text: "Wie weit ist der Build?" });
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual(["Wie weit ist der Build?"]);
    expect(conversation.state).toMatchObject({ phase: "thinking", heard: "Wie weit ist der Build?" });

    // The agent answers over the office's live connection, as it does in the chat.
    conversation.happened("thinking", {}, "chef", "t1");
    conversation.wrote("Er ist grün. Der Deploy ", "chef", "t1");
    expect(conversation.state.phase).toBe("speaking");
    expect(socket.told.at(-1)).toEqual({ type: "say", id: 1, text: "Er ist grün." });
    socket.say({ type: "saying", id: 1 });
    expect(conversation.state.saying).toBe("Er ist grün.");
    socket.onmessage?.({ data: pcm(2400) });
    conversation.wrote("läuft noch.", "chef", "t1");
    conversation.happened("message", { text: "Er ist grün. Der Deploy läuft noch." }, "chef", "t1");
    expect(socket.told.at(-1)).toEqual({ type: "say", id: 2, text: "Der Deploy läuft noch." });
    socket.say({ type: "said", id: 1 });
    socket.say({ type: "saying", id: 2 });
    socket.say({ type: "said", id: 2 });
    // Written to the end, but not said to the end yet.
    expect(conversation.state.phase).toBe("speaking");
    audio.handlers?.onLevel(0, 0);
    expect(conversation.state).toMatchObject({ phase: "listening", saying: "" });
  });

  it("lets its own voice from the loudspeaker pass and is silent when the owner speaks into it", async () => {
    const { conversation, audio, sent, begin } = conversing();
    const socket = await begin();
    socket.say({ type: "turn", id: 1, text: "Wie weit ist der Build?" });
    await vi.advanceTimersByTimeAsync(0);
    conversation.happened("thinking", {}, "chef", "t1");
    conversation.wrote("Der Build ist grün und der Deploy läuft seit einer Minute. ", "chef", "t1");
    socket.say({ type: "saying", id: 1 });
    socket.onmessage?.({ data: pcm(2400) });

    // The microphone hears the loudspeaker: quieter at once, but its own words do not stop it.
    socket.say({ type: "speech", on: true });
    expect(audio.ducked).toEqual([true]);
    socket.say({ type: "heard", id: 2, text: "der Build ist grün und der" });
    expect(conversation.state.phase).toBe("speaking");
    expect(audio.cleared).toBe(0);

    // The owner speaks into it.
    socket.say({ type: "heard", id: 2, text: "der Build ist grün und der warte mal kurz" });
    expect(socket.told.at(-1)).toEqual({ type: "cancel" });
    expect(audio.cleared).toBe(1);
    expect(conversation.state).toMatchObject({ phase: "listening", heard: "warte mal kurz" });
    // The rest of the sentence was on its way: nobody hears it.
    socket.onmessage?.({ data: pcm(2400) });
    expect(audio.played).toHaveLength(1);
    socket.say({ type: "cancelled" });

    socket.say({ type: "heard", id: 2, text: "der Build ist grün und der warte mal kurz ich meine das Office" });
    expect(conversation.state.heard).toBe("warte mal kurz ich meine das Office");
    socket.say({ type: "turn", id: 2, text: "Der Build ist grün und der. Warte mal kurz, ich meine das Office." });
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual(["Wie weit ist der Build?", "Warte mal kurz, ich meine das Office."]);
    expect(conversation.state.phase).toBe("thinking");
  });

  it("ends when the line is lost, and hangs up when the owner ends it", async () => {
    const lost = conversing();
    const first = await lost.begin();
    first.onclose?.();
    expect(lost.conversation.state.phase).toBe("off");
    expect(lost.errors).toEqual(["Die Verbindung zur Stimme ist abgerissen."]);

    const ended = conversing();
    const second = await ended.begin();
    ended.conversation.stop();
    expect(second.told.at(-1)).toEqual({ type: "stop" });
    expect(second.closed).toBe(true);
    expect(ended.audio.closed).toBe(true);
    expect(ended.errors).toEqual([]);
    expect(ended.conversation.state.phase).toBe("off");
  });
});
