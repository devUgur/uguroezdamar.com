import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SentTo } from "../apps/office/src/features/agents/types";
import type { Recognition } from "../apps/office/src/features/agents/ui/chat/useVoiceInput";
import { ANSWER_CHARS, APPROVAL_NOTE, FAILED_NOTE, heardEvent, heardText, interrupted, LIMIT_NOTE, newAnswer, REST_NOTE, type Answer } from "../apps/office/src/features/agents/ui/talk/answer";
import { Conversation, MOMENT_MS, STILL_MS, type SpokenTurn } from "../apps/office/src/features/agents/ui/talk/conversation";
import { fillersOf, pick, toolKind, withoutEcho, type Fillers } from "../apps/office/src/features/agents/ui/talk/fillers";
import { overheard } from "../apps/office/src/features/agents/ui/talk/echo";
import { Listener, spokenOf, TURN_SILENCE_MS, type ListenerHandlers } from "../apps/office/src/features/agents/ui/talk/listener";
import type { SpeakerHandlers } from "../apps/office/src/features/agents/ui/talk/speaker";
import { CODE_NOTE, NO_SPEECH, sayable, sentencesOf, TABLE_NOTE, takeSpeech } from "../apps/office/src/features/agents/ui/talk/speechText";
import { pickVoice } from "../apps/office/src/features/agents/ui/talk/voices";
import type { WorldAgent } from "../apps/office/src/features/agents/world/floorplan";
import { OfficeSimulation } from "../apps/office/src/features/agents/world/simulation";

/** Text as it comes in while it is written: pieces of any size. */
function written(pieces: string[], final = true): string[] {
  let state = NO_SPEECH;
  const said: string[] = [];
  for (const piece of pieces) {
    const taken = takeSpeech(state, piece);
    state = taken.state;
    said.push(...taken.say);
  }
  return final ? [...said, ...takeSpeech(state, "", true).say] : said;
}

describe("what of an answer is said aloud", () => {
  it("says a line without its markup", () => {
    expect(sayable("## Das **wichtigste** zuerst")).toBe("Das wichtigste zuerst");
    expect(sayable("- [ADR 0060](docs/architecture/decisions/0060.md) gilt weiter")).toBe("ADR 0060 gilt weiter");
    expect(sayable("3. Siehe https://www.example.com/a/b?c=d für mehr")).toBe("Siehe example.com für mehr");
    expect(sayable("Fertig 🎉 und _sauber_ ✅")).toBe("Fertig und sauber");
    expect(sayable("---")).toBe("");
  });

  it("says short names in code and leaves out what is for reading", () => {
    expect(sayable("Starte `pnpm dev` im Terminal")).toBe("Starte pnpm dev im Terminal");
    expect(sayable("Der Fehler lag in `sendToAgents(recipients === \"all\" ? \"all\" : ids)`.")).toBe("Der Fehler lag in .");
    expect(sayable("Commit 31c04b6 ist auf dev")).toBe("Commit ist auf dev");
  });

  it("ends a sentence at its mark, not at a date, a list number or an abbreviation", () => {
    expect(sentencesOf("Das geht am 5. Dezember live. Vorher z. B. die Tests, bzw. der Build! Passt das?")).toEqual(["Das geht am 5. Dezember live.", "Vorher z. B. die Tests, bzw. der Build!", "Passt das?"]);
    expect(sentencesOf("…")).toEqual([]);
  });

  it("cuts a sentence nobody says in one breath", () => {
    const long = `${Array.from({ length: 30 }, (_, index) => `Punkt ${index + 1} ist erledigt`).join(", ")}.`;
    const parts = sentencesOf(long);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(220);
    expect(parts.join(" ")).toBe(long);
  });

  it("says a sentence once it has ended, however the text is cut", () => {
    expect(written(["Ich schaue ", "nach. Das dau", "ert einen Mo"], false)).toEqual(["Ich schaue nach."]);
    expect(written(["Ich schaue ", "nach. Das dau", "ert einen Mo", "ment"])).toEqual(["Ich schaue nach.", "Das dauert einen Moment"]);
    // The same sentences, letter by letter.
    expect(written([..."Erstens: fertig.\nZweitens läuft der Test. "], false)).toEqual(["Erstens:", "fertig.", "Zweitens läuft der Test."]);
  });

  it("waits while a link or inline code is still open", () => {
    expect(written(["Lies [den Plan. Er "], false)).toEqual([]);
    expect(written(["Lies [den Plan. Er ", "ist kurz](docs/plan.md). Dann "], false)).toEqual(["Lies den Plan.", "Er ist kurz."]);
    expect(written(["Nimm `a. b` dafür. Und "], false)).toEqual(["Nimm a. b dafür."]);
  });

  it("makes one remark of a block of code and one of a table", () => {
    const said = written(["So sieht es aus:\n```ts\nconst a = 1;\n", "console.log(a);\n```\n```sh\npnpm check\n```\nDas war es.\n"]);
    expect(said).toEqual(["So sieht es aus:", CODE_NOTE, "Das war es."]);
    expect(written(["| Schritt | Stand |\n| --- | --- |\n| G0 | fertig |\n\nMehr nicht.\n| a | b |\n"])).toEqual([TABLE_NOTE, "Mehr nicht.", TABLE_NOTE]);
  });

  it("says nothing of a block of code that never closed", () => {
    expect(written(["Hier:\n```\nrm -rf node_modules\nund noch mehr"])).toEqual(["Hier:", CODE_NOTE]);
  });
});

/** An answer after these pieces and events, and everything that was said. */
function heard(steps: Array<string | [type: string, data?: Record<string, unknown>]>, from: Answer = newAnswer("t1")): { answer: Answer; said: string[] } {
  let answer = from;
  const said: string[] = [];
  for (const step of steps) {
    const next = typeof step === "string" ? heardText(answer, step) : heardEvent(answer, step[0], step[1] ?? {});
    answer = next.answer;
    said.push(...next.say);
  }
  return { answer, said };
}

describe("one answer in a spoken conversation", () => {
  it("is said while it is written and ends when it is stored", () => {
    const { answer, said } = heard([["thinking"], "Ja, das ", "geht. Ich habe ", "es geprüft", ["message", { text: "Ja, das geht. Ich habe es geprüft" }]]);
    expect(said).toEqual(["Ja, das geht.", "Ich habe es geprüft"]);
    expect(answer.done).toBe(true);
  });

  it("says a stored answer as a whole when nothing of it came live", () => {
    const { answer, said } = heard([["message", { text: "Alles grün. **Zwei** Tickets sind offen." }]]);
    expect(said).toEqual(["Alles grün.", "Zwei Tickets sind offen."]);
    expect(answer.done).toBe(true);
  });

  it("says the end of a stored answer when the live text broke off", () => {
    const { said } = heard(["Der Build läuft. Danach ", ["message", { text: "Der Build läuft. Danach kommt der Deploy." }]]);
    expect(said).toEqual(["Der Build läuft.", "Danach", "kommt der Deploy."]);
  });

  it("goes on after a tool call: the turn stays the partner's", () => {
    const { answer, said } = heard(["Ich sehe nach", ["tool_call", { name: "read_file" }], ["thinking"], "Gefunden. "]);
    expect(said).toEqual(["Ich sehe nach", "Gefunden."]);
    expect(answer.done).toBe(false);
  });

  it("stops after what anybody listens to and points to the chat", () => {
    const sentence = "Das ist ein Satz von genau fünfzig Zeichen Länge!!! ";
    const { answer, said } = heard(Array.from({ length: 40 }, () => sentence));
    expect(said.at(-1)).toBe(REST_NOTE);
    expect(said.filter((line) => line === REST_NOTE)).toHaveLength(1);
    expect(said.slice(0, -1).join("").length).toBeLessThan(ANSWER_CHARS + sentence.length);
    expect(answer.muted).toBe(true);
    expect(heard(["Noch mehr. ", ["message", { text: "Noch mehr." }]], answer).said).toEqual([]);
  });

  it("says nothing more once the owner interrupted, and still ends", () => {
    const begun = heard(["Zuerst das eine. Dann "]);
    const { answer, said } = heard(["das andere. ", ["message", { text: "Zuerst das eine. Dann das andere." }]], interrupted(begun.answer));
    expect(said).toEqual([]);
    expect(answer.done).toBe(true);
  });

  it("says why the turn ended where no answer comes", () => {
    expect(heard([["approval_requested"]])).toMatchObject({ said: [APPROVAL_NOTE], answer: { done: true } });
    expect(heard(["Moment. ", ["error", { message: "boom" }]]).said).toEqual(["Moment.", FAILED_NOTE]);
    expect(heard([["budget_blocked"]]).said).toEqual([LIMIT_NOTE]);
    expect(heard([["stopped"]])).toMatchObject({ said: [], answer: { done: true } });
    // What the owner said himself, and anything unknown, is not the partner's turn.
    expect(heard([["user_message", { text: "Hallo" }], ["cost"]])).toMatchObject({ said: [], answer: { done: false } });
  });
});

describe("the owner's voice and the partner's own", () => {
  const spoken = "Der Build ist grün. Der Deploy läuft noch, danach prüfe ich die Buildstatus-Seite.";

  it("lets the partner's own words pass when they come back over the loudspeaker", () => {
    expect(overheard("der Build ist grün", spoken).owner).toBe(false);
    expect(overheard("Der Build ist grün der Deploy läuft noch", spoken).owner).toBe(false);
    // As a recognition hears it: a letter off, a word missing, a compound in two.
    expect(overheard("der Bild ist grün", spoken).owner).toBe(false);
    expect(overheard("der Deploy läuft danach prüfe ich die Build Status Seite", spoken).owner).toBe(false);
    // One word it got wrong altogether is not the owner yet.
    expect(overheard("der Build ist Grimm der Deploy läuft noch", spoken).owner).toBe(false);
    expect(overheard("", spoken).owner).toBe(false);
  });

  it("hears the owner when he speaks into it, also with words the partner used", () => {
    expect(overheard("der Build ist grün nein das ist falsch", spoken)).toEqual({ owner: true, words: "nein das ist falsch" });
    expect(overheard("Warte mal, ich habe eine Frage", spoken)).toEqual({ owner: true, words: "Warte mal, ich habe eine Frage" });
    // One word of his own may be a mistake of the recognition; the second makes it him.
    expect(overheard("der Build ist grün aber", spoken).owner).toBe(false);
    expect(overheard("der Build ist grün aber wieso", spoken)).toEqual({ owner: true, words: "aber wieso" });
  });

  it("takes one word that tells the partner to stop, and sends nothing for it", () => {
    expect(overheard("Stopp", spoken)).toEqual({ owner: true, words: "" });
    expect(overheard("der Deploy läuft noch Stopp!", spoken)).toEqual({ owner: true, words: "" });
    expect(overheard("Moment, wie lange noch", spoken)).toEqual({ owner: true, words: "Moment, wie lange noch" });
    // Not when the partner says the word itself.
    expect(overheard("einen Moment", "Einen Moment, ich sehe nach.").owner).toBe(false);
  });

  it("does not take two of the partner's own words in another order for the owner (dev, 05.12.2026)", () => {
    const answer = "Bei mir ist alles gut, danke, ruhig hier. Es arbeitet gerade niemand, und auf deine Freigabe wartet auch nichts. Die Auswahl von eben steht noch offen.";
    // What the recognition made of the loudspeaker's "und auf deine": it became a message, and the agent answered it.
    expect(overheard("und die", answer).owner).toBe(false);
    expect(overheard("und die Auswahl", answer).owner).toBe(false);
    // A word the partner did not say makes it the owner again.
    expect(overheard("und die Projekte", answer)).toEqual({ owner: true, words: "und die Projekte" });
  });

  it("hears anything as the owner while the partner has said nothing yet", () => {
    expect(overheard("und noch etwas", "")).toEqual({ owner: true, words: "und noch etwas" });
    expect(overheard("äh", "").owner).toBe(false);
  });
});

/** A conversation with ears and a mouth the test drives. */
function talking(
  send: (text: string, turn: SpokenTurn) => Promise<SentTo | null> = async () => ({ to: "chef", ok: true, threadId: "t1" }),
  overhears = false,
  fillers: Fillers | null = null,
) {
  const errors: string[] = [];
  const waiting: string[] = [];
  const room = { listening: false, overhearing: false, begun: "", unlocked: false, ears: null as ListenerHandlers | null, mouth: null as SpeakerHandlers | null };
  const conversation = new Conversation({
    partner: "chef",
    ears: (handlers) => {
      room.ears = handlers;
      return {
        start: (said = "") => void Object.assign(room, { listening: true, overhearing: false, begun: said }),
        overhear: () => void Object.assign(room, { listening: false, overhearing: true }),
        stop: () => void Object.assign(room, { listening: false, overhearing: false }),
      };
    },
    mouth: (handlers) => {
      room.mouth = handlers;
      return {
        get speaking() {
          return waiting.length > 0;
        },
        unlock: () => void (room.unlocked = true),
        say: (text) => void waiting.push(text),
        cancel: () => void (waiting.length = 0),
      };
    },
    send,
    onError: (message) => errors.push(message),
    onChange: () => undefined,
    overhears: () => overhears,
    fillers: () => fillers,
  });
  return {
    conversation,
    errors,
    waiting,
    room,
    /** The owner says this and pauses; the message is on its way or has arrived. */
    owner: async (text: string) => {
      room.ears?.onHeard(text);
      room.listening = false;
      room.ears?.onTurn(text);
      await Promise.resolve();
      await Promise.resolve();
    },
    /** The mouth says all that waits. */
    said: () => {
      const all = waiting.splice(0);
      for (const sentence of all) room.mouth?.onSaying(sentence);
      if (all.length) room.mouth?.onDrained();
      return all;
    },
  };
}

describe("whose turn it is in a spoken conversation", () => {
  it("goes from the owner to the partner and back", async () => {
    const { conversation, room, waiting, owner, said } = talking();
    expect(conversation.state.phase).toBe("off");
    conversation.start();
    expect(conversation.state.phase).toBe("listening");
    expect(room).toMatchObject({ listening: true, unlocked: true });

    room.ears?.onHeard("Wie weit");
    expect(conversation.state.heard).toBe("Wie weit");
    await owner("Wie weit ist der Build");
    expect(conversation.state).toMatchObject({ phase: "thinking", heard: "Wie weit ist der Build" });

    conversation.happened("thinking", { step: 1 }, "chef", "t1");
    conversation.wrote("Der Build ist grün. Der Deploy ", "chef", "t1");
    expect(conversation.state.phase).toBe("speaking");
    expect(waiting).toEqual(["Der Build ist grün."]);
    expect(room.listening).toBe(false);

    conversation.wrote("läuft noch.", "chef", "t1");
    conversation.happened("message", { text: "Der Build ist grün. Der Deploy läuft noch." }, "chef", "t1");
    // Not the owner's turn before all of it is said.
    expect(conversation.state.phase).toBe("speaking");
    expect(said()).toEqual(["Der Build ist grün.", "Der Deploy läuft noch."]);
    expect(conversation.state).toMatchObject({ phase: "listening", heard: "", saying: "" });
    expect(room.listening).toBe(true);
  });

  it("hears only its partner, and only in the conversation the message went to", async () => {
    const { conversation, waiting, owner } = talking();
    conversation.start();
    // Before the owner has said anything, nothing is an answer.
    conversation.wrote("Ich bin fertig. ", "chef", "t1");
    await owner("Hallo");
    conversation.wrote("Ich bin es nicht. ", "developer", "t1");
    conversation.wrote("Anderes Gespräch. ", "chef", "t2");
    conversation.happened("message", { text: "Fertig." }, "developer", "t1");
    expect(waiting).toEqual([]);
    expect(conversation.state.phase).toBe("thinking");
  });

  it("waits while the partner uses a tool, and goes on with the next step", async () => {
    const { conversation, owner, said } = talking();
    conversation.start();
    await owner("Schau nach");
    conversation.wrote("Ich sehe nach. ", "chef", "t1");
    conversation.happened("tool_call", { tool: "read_file" }, "chef", "t1");
    expect(said()).toEqual(["Ich sehe nach."]);
    expect(conversation.state.phase).toBe("thinking");
    conversation.happened("thinking", { step: 2 }, "chef", "t1");
    conversation.happened("message", { text: "Alles da." }, "chef", "t1");
    expect(said()).toEqual(["Alles da."]);
    expect(conversation.state.phase).toBe("listening");
  });

  it("is the owner's turn at once when he interrupts, and the cut-off step is not said later", async () => {
    const { conversation, room, waiting, owner, said } = talking(async () => ({ to: "chef", ok: true, threadId: "t1", busy: true }));
    conversation.start();
    await owner("Erzähl");
    conversation.wrote("Erstens das. Zweitens ", "chef", "t1");
    conversation.interrupt();
    expect(waiting).toEqual([]);
    expect(conversation.state.phase).toBe("listening");
    expect(room.listening).toBe(true);
    conversation.wrote("jenes. Drittens mehr. ", "chef", "t1");
    expect(waiting).toEqual([]);

    // The partner is still at that step: it reads the next message at its next one.
    await owner("Kürzer bitte");
    conversation.wrote("Viertens noch mehr. ", "chef", "t1");
    conversation.happened("tool_call", { tool: "read_file" }, "chef", "t1");
    expect(waiting).toEqual([]);
    expect(conversation.state.phase).toBe("thinking");
    conversation.happened("thinking", { step: 2 }, "chef", "t1");
    conversation.wrote("Kurz: es läuft. ", "chef", "t1");
    expect(said()).toEqual(["Kurz:", "es läuft."]);
  });

  it("never leaves the owner waiting when the cut-off run ends without another step", async () => {
    const { conversation, waiting, owner } = talking(async () => ({ to: "chef", ok: true, threadId: "t1", busy: true }));
    conversation.start();
    await owner("Erzähl");
    conversation.wrote("Erstens das. ", "chef", "t1");
    conversation.interrupt();
    await owner("Stopp");
    conversation.happened("message", { text: "Erstens das. Zweitens jenes." }, "chef", "t1");
    expect(waiting).toEqual([]);
    expect(conversation.state.phase).toBe("listening");
  });

  it("does not talk over the owner once he has begun to speak", async () => {
    const { conversation, room, waiting, owner, said } = talking();
    conversation.start();
    await owner("Hallo");
    conversation.happened("message", { text: "Hallo Ugur." }, "chef", "t1");
    said();
    // Nobody speaks: what the partner adds is still said.
    conversation.wrote("Noch etwas. ", "chef", "t1");
    expect(said()).toEqual(["Noch etwas."]);
    conversation.happened("message", { text: "Noch etwas." }, "chef", "t1");
    expect(conversation.state.phase).toBe("listening");
    room.ears?.onHeard("Und");
    conversation.wrote("Und noch etwas. ", "chef", "t1");
    expect(waiting).toEqual([]);
    expect(conversation.state).toMatchObject({ phase: "listening", heard: "Und" });
  });

  it("says so when a message did not arrive, and listens again", async () => {
    const refused = talking(async () => ({ to: "chef", ok: false, error: "Tageslimit erreicht." }));
    refused.conversation.start();
    await refused.owner("Hallo");
    expect(refused.errors).toEqual(["Tageslimit erreicht."]);
    expect(refused.conversation.state.phase).toBe("listening");
    expect(refused.room.listening).toBe(true);
    refused.conversation.wrote("Text von früher. ", "chef", "t1");
    expect(refused.waiting).toEqual([]);

    const broken = talking(async () => {
      throw new Error("Keine Verbindung.");
    });
    broken.conversation.start();
    await broken.owner("Hallo");
    expect(broken.errors).toEqual(["Keine Verbindung."]);
    expect(broken.conversation.state.phase).toBe("listening");
  });

  it("ends for good: nothing that comes back later starts it again", async () => {
    let arrive: (sent: SentTo) => void = () => undefined;
    const { conversation, room, waiting, errors, owner } = talking(() => new Promise<SentTo>((resolve) => (arrive = resolve)));
    conversation.start();
    await owner("Hallo");
    conversation.stop();
    arrive({ to: "chef", ok: false, error: "zu spät" });
    await Promise.resolve();
    await Promise.resolve();
    conversation.wrote("Hallo Ugur. ", "chef", "t1");
    conversation.happened("message", { text: "Hallo Ugur." }, "chef", "t1");
    expect(conversation.state).toEqual({ phase: "off", heard: "", saying: "" });
    expect(room.listening).toBe(false);
    expect(waiting).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("stays open while the partner speaks, and the owner speaking into it has the turn", async () => {
    const { conversation, room, waiting, owner, said } = talking(async () => ({ to: "chef", ok: true, threadId: "t1", busy: true }), true);
    conversation.start();
    await owner("Wie weit ist der Build");
    // The partner has the turn: listening goes on, without turns.
    expect(room).toMatchObject({ listening: false, overhearing: true });
    conversation.wrote("Der Build ist grün. Der Deploy läuft noch. Danach ", "chef", "t1");
    expect(waiting).toEqual(["Der Build ist grün.", "Der Deploy läuft noch."]);
    expect(room.overhearing).toBe(true);

    // Its own words over the loudspeaker change nothing.
    room.ears?.onOverheard("der Bild ist grün der Deploy");
    expect(conversation.state.phase).toBe("speaking");
    expect(waiting).toHaveLength(2);

    room.ears?.onOverheard("der Bild ist grün der Deploy nein warte ich meinte");
    expect(waiting).toEqual([]);
    expect(conversation.state).toMatchObject({ phase: "listening", heard: "nein warte ich meinte" });
    expect(room).toMatchObject({ listening: true, overhearing: false, begun: "nein warte ich meinte" });

    // The rest of the step that was cut off is not said; the answer to what he said is.
    conversation.wrote("kommt der Test. ", "chef", "t1");
    await owner("nein warte ich meinte den von gestern");
    conversation.wrote("Und dann noch mehr. ", "chef", "t1");
    expect(waiting).toEqual([]);
    conversation.happened("thinking", { step: 2 }, "chef", "t1");
    conversation.wrote("Der von gestern war rot. ", "chef", "t1");
    expect(said()).toEqual(["Der von gestern war rot."]);
  });

  it("is silent at a word and sends nothing for it", async () => {
    const { conversation, room, waiting, owner } = talking(undefined, true);
    conversation.start();
    await owner("Erzähl");
    conversation.wrote("Erstens das. Zweitens jenes. ", "chef", "t1");
    room.ears?.onOverheard("erstens das Stopp");
    expect(waiting).toEqual([]);
    expect(conversation.state).toMatchObject({ phase: "listening", heard: "" });
    expect(room.begun).toBe("");
  });

  it("hears the owner go on while the partner still thinks", async () => {
    const { conversation, room, owner } = talking(undefined, true);
    conversation.start();
    await owner("Schau nach dem Build");
    expect(conversation.state.phase).toBe("thinking");
    room.ears?.onOverheard("und nach");
    expect(conversation.state).toMatchObject({ phase: "listening", heard: "und nach" });
    // What is overheard in his own turn is nothing new.
    room.ears?.onOverheard("irgendwas ganz anderes");
    expect(conversation.state.heard).toBe("und nach");
  });

  it("listens to nobody while the partner speaks where speaking into it is switched off", async () => {
    const { conversation, room, waiting, owner } = talking();
    conversation.start();
    await owner("Erzähl");
    expect(room).toMatchObject({ listening: false, overhearing: false });
    conversation.wrote("Erstens das. ", "chef", "t1");
    room.ears?.onOverheard("nein warte ich meinte");
    expect(waiting).toEqual(["Erstens das."]);
    expect(conversation.state.phase).toBe("speaking");
  });

  it("ends when the browser cannot listen, and says why", () => {
    const { conversation, room, errors } = talking();
    conversation.start();
    room.ears?.onError("Das Mikrofon ist nicht erlaubt.");
    expect(conversation.state.phase).toBe("off");
    expect(errors).toEqual(["Das Mikrofon ist nicht erlaubt."]);
  });
});

describe("the voice of a person", () => {
  const voices = [
    { name: "Microsoft Katja Online (Natural) - German (Germany)", lang: "de-DE" },
    { name: "Microsoft Conrad Online (Natural) - German (Germany)", lang: "de-DE" },
    { name: "Microsoft Hedda - German (Germany)", lang: "de-DE" },
    { name: "Google US English", lang: "en-US" },
    { name: "Zarvox", lang: "de_DE" },
  ];

  it("is one of the better voices of the language, the same one every time", () => {
    const chef = pickVoice(voices, "de-DE", "chef");
    expect(chef?.name).toMatch(/Natural/);
    expect(pickVoice([...voices].reverse(), "de", "chef")).toBe(chef);
    expect(new Set(["chef", "developer", "reviewer", "devops", "tech-lead"].map((id) => pickVoice(voices, "de-DE", id)?.name)).size).toBe(2);
  });

  it("takes any voice of the language before none, and never one made for effect", () => {
    expect(pickVoice(voices.slice(2), "de-DE", "chef")?.name).toBe("Microsoft Hedda - German (Germany)");
    expect(pickVoice(voices.slice(3), "de-DE", "chef")).toBeNull();
    expect(pickVoice(voices, "fr-FR", "chef")).toBeNull();
  });
});

/** A speech recognition as browsers have it, driven by the test. */
class FakeRecognition implements Recognition {
  static made: FakeRecognition[] = [];
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: Recognition["onresult"] = null;
  onerror: Recognition["onerror"] = null;
  onend: Recognition["onend"] = null;
  started = false;
  constructor() {
    FakeRecognition.made.push(this);
  }
  start = () => void (this.started = true);
  stop = () => this.onend?.();
  abort = () => this.onend?.();
  hears(...transcripts: string[]) {
    this.onresult?.({ resultIndex: 0, results: transcripts.map((transcript) => Object.assign([{ transcript }], { isFinal: false })) });
  }
}

describe("listening to the owner", () => {
  const events: string[] = [];
  const listener = () => new Listener({ onHeard: (text) => events.push(`heard:${text}`), onTurn: (text) => events.push(`turn:${text}`), onOverheard: (text) => events.push(`overheard:${text}`), onError: (message) => events.push(`error:${message}`) }, () => "de-DE");
  const latest = () => FakeRecognition.made.at(-1)!;

  beforeEach(() => {
    vi.useFakeTimers();
    events.length = 0;
    FakeRecognition.made = [];
    vi.stubGlobal("window", { webkitSpeechRecognition: FakeRecognition });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("joins what a recognition understood, also where a browser repeats itself", () => {
    expect(spokenOf(["Wie weit ", " ist der Build", ""])).toBe("Wie weit ist der Build");
    // Chrome on Android: every result says everything again.
    expect(spokenOf(["wie", "wie weit", "Wie weit ist der Build"])).toBe("Wie weit ist der Build");
    expect(spokenOf([])).toBe("");
  });

  it("takes a pause as the end of a turn", () => {
    const ears = listener();
    ears.start();
    expect(latest()).toMatchObject({ started: true, lang: "de-DE", continuous: true, interimResults: true });
    latest().hears("Wie weit ");
    vi.advanceTimersByTime(TURN_SILENCE_MS - 100);
    latest().hears("Wie weit ", "ist der Build");
    vi.advanceTimersByTime(TURN_SILENCE_MS - 100);
    expect(events).toEqual(["heard:Wie weit", "heard:Wie weit ist der Build"]);
    vi.advanceTimersByTime(100);
    expect(events.at(-1)).toBe("turn:Wie weit ist der Build");
    expect(ears.listening).toBe(false);
  });

  it("starts again when the browser ends on its own, and keeps what was said", () => {
    const ears = listener();
    ears.start();
    latest().hears("Erstens");
    vi.advanceTimersByTime(500);
    latest().onend?.();
    expect(FakeRecognition.made).toHaveLength(2);
    latest().hears("zweitens");
    vi.advanceTimersByTime(TURN_SILENCE_MS);
    expect(events.at(-1)).toBe("turn:Erstens zweitens");
  });

  it("does not take silence as a turn and goes on listening", () => {
    const ears = listener();
    ears.start();
    vi.advanceTimersByTime(10_000);
    latest().onerror?.({ error: "no-speech" });
    latest().onend?.();
    expect(events).toEqual([]);
    expect(ears.listening).toBe(true);
    expect(FakeRecognition.made).toHaveLength(2);
  });

  it("says so when the microphone is refused or the browser will not listen", () => {
    const refused = listener();
    refused.start();
    latest().onerror?.({ error: "not-allowed" });
    expect(events).toEqual(["error:Das Mikrofon ist nicht erlaubt. Erlaube es in den Einstellungen des Browsers."]);
    expect(refused.listening).toBe(false);

    events.length = 0;
    const deaf = listener();
    deaf.start();
    for (let ends = 0; ends < 3; ends += 1) latest().onend?.();
    expect(events).toEqual(["error:Der Browser hört nicht zu. Tippe noch einmal auf Sprechen."]);
    expect(deaf.listening).toBe(false);
  });

  it("passes on what it hears while the partner has the turn, and takes none of it as a turn", () => {
    const ears = listener();
    ears.overhear();
    latest().hears("der Build ist grün");
    vi.advanceTimersByTime(TURN_SILENCE_MS * 3);
    expect(events).toEqual(["overheard:der Build ist grün"]);
    // The browser ends on its own: it goes on, and only what is heard now counts.
    latest().onend?.();
    latest().hears("der Deploy läuft");
    expect(events.at(-1)).toBe("overheard:der Deploy läuft");
    expect(ears.listening).toBe(true);
  });

  it("begins the owner's turn with what he said into the partner's words", () => {
    const ears = listener();
    ears.overhear();
    const overhearing = latest();
    overhearing.hears("der Build ist grün nein warte");
    ears.start("nein warte");
    // A new recognition: what the old one heard of the partner is not his.
    expect(FakeRecognition.made).toHaveLength(2);
    overhearing.hears("der Build ist grün nein warte ich");
    latest().hears("ich meinte gestern");
    expect(events.at(-1)).toBe("heard:nein warte ich meinte gestern");
    vi.advanceTimersByTime(TURN_SILENCE_MS);
    expect(events.at(-1)).toBe("turn:nein warte ich meinte gestern");
  });

  it("sends what he said into it also when he says no more", () => {
    const ears = listener();
    ears.overhear();
    ears.start("das reicht");
    vi.advanceTimersByTime(TURN_SILENCE_MS);
    expect(events).toEqual(["turn:das reicht"]);
  });

  it("hears nothing after it was stopped", () => {
    const ears = listener();
    ears.start();
    const recognition = latest();
    recognition.hears("Halt");
    ears.stop();
    recognition.hears("Halt stopp");
    vi.advanceTimersByTime(TURN_SILENCE_MS * 2);
    expect(events).toEqual(["heard:Halt"]);
    expect(FakeRecognition.made).toHaveLength(1);
  });
});

describe("the partner of a spoken conversation in the world", () => {
  const agent = (id: string, role: string, x = 1): WorldAgent => ({ id, role, desk: { x, y: 1 } });
  const T0 = 1_790_000_000_000;

  it("speaks and listens where it sits, whatever it does otherwise, until the conversation ends", () => {
    const simulation = new OfficeSimulation([agent("chef", "ceo"), agent("developer", "coding-agent", 2)], { chef: { activity: "working" }, developer: { activity: "working" } }, T0);
    simulation.advance(T0);
    expect(simulation.view("chef")?.posture).toBe("type");
    simulation.converse("chef", "talk");
    expect(simulation.view("chef")?.posture).toBe("talk");
    expect(simulation.view("developer")?.posture).toBe("type");
    simulation.converse("chef", "listen");
    expect(simulation.view("chef")?.posture).toBe("listen");
    // Ending somebody else's conversation ends nothing.
    simulation.converse("developer", null);
    expect(simulation.view("chef")?.posture).toBe("listen");
    simulation.converse("chef", null);
    expect(simulation.view("chef")?.posture).toBe("type");
  });
});

describe("the small things a person says while it works", () => {
  const de = fillersOf("de") as Fillers;
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("knows what a tool is for, and says another phrase each time", () => {
    expect(toolKind("repo_read_file")).toBe("code");
    expect(toolKind("github_search")).toBe("code");
    expect(toolKind("sandbox_run")).toBe("run");
    expect(toolKind("repo_commit_files")).toBe("hand");
    expect(toolKind("delegate")).toBe("hand");
    expect(toolKind("tasks_list")).toBe("work");
    expect(toolKind("team_status")).toBe("team");
    expect(toolKind("memory_search")).toBe("memory");
    expect(toolKind("offer_choices")).toBe("other");
    expect(pick(["a", "b", "c"], 1)).toBe("b");
    expect(pick(["a", "b", "c"], 3)).toBe("a");
    expect(pick([], 2)).toBe("");
    expect(fillersOf("en")?.cutIn.length).toBeGreaterThan(2);
    expect(fillersOf("tr")).toBeNull();
  });

  it("says what it is doing when a tool begins before it said a word", async () => {
    const { conversation, waiting, owner, said } = talking(undefined, false, de);
    conversation.start();
    await owner("Wie weit ist der Build");
    conversation.happened("thinking", { step: 1 }, "chef", "t1");
    conversation.happened("tool_call", { tool: "repo_read_file" }, "chef", "t1");
    expect(waiting).toHaveLength(1);
    expect(de.tools.code).toContain(waiting[0]);
    expect(conversation.state.phase).toBe("speaking");
    const first = said()[0];

    // The second tool of the same answer is not announced again.
    conversation.happened("tool_call", { tool: "tasks_list" }, "chef", "t1");
    expect(waiting).toEqual([]);
    conversation.happened("message", { text: "Der Build ist grün." }, "chef", "t1");
    expect(said()).toEqual(["Der Build ist grün."]);

    // The next time it is another phrase.
    await owner("Und der Deploy");
    conversation.happened("tool_call", { tool: "repo_list_files" }, "chef", "t1");
    expect(de.tools.code).toContain(waiting[0]);
    expect(waiting[0]).not.toBe(first);
  });

  it("leaves the announcement to the partner when it made one itself", async () => {
    const { conversation, waiting, owner } = talking(undefined, false, de);
    conversation.start();
    await owner("Wie weit ist der Build");
    conversation.wrote("Ich schau kurz nach. ", "chef", "t1");
    conversation.happened("tool_call", { tool: "repo_read_file" }, "chef", "t1");
    expect(waiting).toEqual(["Ich schau kurz nach."]);
  });

  it("says that it needs a moment, then that it is still at it, and then lets it be", async () => {
    const { conversation, waiting, owner, said } = talking(undefined, false, de);
    conversation.start();
    await owner("Wie weit ist der Build");
    vi.advanceTimersByTime(MOMENT_MS - 1);
    expect(waiting).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(de.moment).toContain(waiting[0]);
    said();
    expect(conversation.state.phase).toBe("thinking");

    vi.advanceTimersByTime(STILL_MS);
    expect(de.still).toContain(waiting[0]);
    said();
    vi.advanceTimersByTime(STILL_MS);
    expect(de.still).toContain(waiting[0]);
    said();
    vi.advanceTimersByTime(STILL_MS * 3);
    expect(waiting).toEqual([]);
  });

  it("does not ask for patience once the answer is there, nor after the owner took the turn", async () => {
    const { conversation, waiting, owner, said } = talking(undefined, false, de);
    conversation.start();
    await owner("Wie weit ist der Build");
    conversation.happened("message", { text: "Der Build ist grün." }, "chef", "t1");
    said();
    expect(conversation.state.phase).toBe("listening");
    vi.advanceTimersByTime(STILL_MS * 2);
    expect(waiting).toEqual([]);

    await owner("Und der Deploy");
    conversation.interrupt();
    vi.advanceTimersByTime(STILL_MS * 2);
    expect(waiting).toEqual([]);
  });

  it("says nothing of its own in a language it has no phrases for", async () => {
    const { conversation, waiting, owner } = talking();
    conversation.start();
    await owner("Wie weit ist der Build");
    conversation.happened("tool_call", { tool: "repo_read_file" }, "chef", "t1");
    vi.advanceTimersByTime(STILL_MS * 2);
    expect(waiting).toEqual([]);
  });

  it("tells the partner where it was cut off, and says at once that it heard", async () => {
    const turns: SpokenTurn[] = [];
    const { conversation, room, waiting, owner } = talking(
      async (_text, turn) => {
        turns.push(turn);
        return { to: "chef", ok: true, threadId: "t1", busy: turns.length > 1 };
      },
      false,
      de,
    );
    conversation.start();
    await owner("Wie weit ist der Build");
    expect(turns).toEqual([{}]);
    conversation.wrote("Der Build ist grün. Der Deploy läuft noch. ", "chef", "t1");
    room.mouth?.onSaying("Der Build ist grün.");
    conversation.interrupt();
    expect(waiting).toEqual([]);
    expect(conversation.state.phase).toBe("listening");

    await owner("Nein, ich meine den von gestern");
    expect(turns[1]).toEqual({ cutOff: "Der Build ist grün." });
    expect(waiting).toHaveLength(1);
    expect(de.cutIn).toContain(waiting[0]);

    // Only the one after the interruption carries it.
    conversation.happened("thinking", { step: 2 }, "chef", "t1");
    conversation.happened("message", { text: "Ach so, der von gestern ist rot." }, "chef", "t1");
    room.mouth?.onSaying("Ach so, der von gestern ist rot.");
    waiting.length = 0;
    room.mouth?.onDrained();
    await owner("Danke");
    expect(turns[2]).toEqual({});
  });

  it("is quiet again when the message after an interruption does not arrive", async () => {
    let fail = false;
    const { conversation, room, waiting, errors, owner } = talking(async () => (fail ? { to: "chef", ok: false, error: "Keine Verbindung." } : { to: "chef", ok: true, threadId: "t1" }), false, de);
    conversation.start();
    await owner("Wie weit ist der Build");
    conversation.wrote("Der Build ist grün. ", "chef", "t1");
    room.mouth?.onSaying("Der Build ist grün.");
    conversation.interrupt();
    fail = true;
    await owner("Nein, warte");
    expect(errors).toEqual(["Keine Verbindung."]);
    expect(waiting).toEqual([]);
    expect(conversation.state.phase).toBe("listening");
  });
});

describe("one reaction, not two", () => {
  const de = fillersOf("de") as Fillers;
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("knows the partner's own words for what the office just said", () => {
    expect(withoutEcho("Ah, okay.", "ack")).toBe("");
    expect(withoutEcho("Alles klar!", "ack")).toBe("");
    expect(withoutEcho("Okay, der Build von gestern ist rot.", "ack")).toBe("Der Build von gestern ist rot.");
    expect(withoutEcho("Ah, verstehe, du meinst den Deploy.", "ack")).toBe("Du meinst den Deploy.");
    expect(withoutEcho("Der Build ist rot.", "ack")).toBe("Der Build ist rot.");
    expect(withoutEcho("Klar ist das noch nicht.", "ack")).toBe("Klar ist das noch nicht.");
    expect(withoutEcho("Got it.", "ack")).toBe("");

    expect(withoutEcho("Moment, ich schau kurz nach.", "hold")).toBe("");
    expect(withoutEcho("Einen Moment bitte.", "hold")).toBe("");
    expect(withoutEcho("Ich schau kurz in die Tickets.", "hold")).toBe("");
    expect(withoutEcho("Okay, ich seh mir das mal kurz an.", "hold")).toBe("");
    expect(withoutEcho("Lass mich kurz nachsehen.", "hold")).toBe("");
    expect(withoutEcho("Let me check the board.", "hold")).toBe("");
    // What says something is kept, also where it begins alike.
    expect(withoutEcho("Ich sehe drei offene Tickets.", "hold")).toBe("Ich sehe drei offene Tickets.");
    expect(withoutEcho("Ich schau mir das an und melde mich, sobald die Tests durch sind, in Ordnung?", "hold")).not.toBe("");
    expect(withoutEcho("Der Build ist grün.", "hold")).toBe("Der Build ist grün.");
    expect(withoutEcho("Okay.", "hold")).toBe("Okay.");
  });

  it("does not say okay twice after an interruption, and no moment after it", async () => {
    const { conversation, room, waiting, owner, said } = talking(undefined, false, de);
    conversation.start();
    await owner("Wie weit ist der Build");
    conversation.wrote("Der Build ist grün. ", "chef", "t1");
    room.mouth?.onSaying("Der Build ist grün.");
    conversation.interrupt();
    await owner("Nein, den von gestern");
    expect(de.cutIn).toContain(said()[0]);
    expect(conversation.state.phase).toBe("thinking");

    // No "one moment" a few seconds after the "okay".
    vi.advanceTimersByTime(MOMENT_MS + 500);
    expect(waiting).toEqual([]);

    conversation.happened("thinking", { step: 2 }, "chef", "t1");
    conversation.wrote("Ah, okay. Der von gestern ist rot. ", "chef", "t1");
    expect(waiting).toEqual(["Der von gestern ist rot."]);
  });

  it("keeps only the news of a sentence that begins with the same reaction", async () => {
    const { conversation, room, waiting, owner, said } = talking(undefined, false, de);
    conversation.start();
    await owner("Wie weit ist der Build");
    conversation.wrote("Der Build ist grün. ", "chef", "t1");
    room.mouth?.onSaying("Der Build ist grün.");
    conversation.interrupt();
    await owner("Nein, den von gestern");
    said();
    conversation.happened("message", { text: "Alles klar, der von gestern ist rot. Okay?" }, "chef", "t1");
    expect(waiting).toEqual(["Der von gestern ist rot.", "Okay?"]);
  });

  it("leaves out the partner's own moment after the office said one, once", async () => {
    const { conversation, waiting, owner, said } = talking(undefined, false, de);
    conversation.start();
    await owner("Wie weit ist der Build");
    vi.advanceTimersByTime(MOMENT_MS);
    expect(de.moment).toContain(said()[0]);
    conversation.wrote("Moment, ich schau kurz nach. ", "chef", "t1");
    expect(waiting).toEqual([]);
    conversation.happened("tool_call", { tool: "repo_read_file" }, "chef", "t1");
    expect(waiting).toEqual([]);
    conversation.happened("thinking", { step: 2 }, "chef", "t1");
    conversation.wrote("Moment, das dauert länger als gedacht. Der Build ist grün. ", "chef", "t1");
    expect(waiting).toEqual(["Moment, das dauert länger als gedacht.", "Der Build ist grün."]);
  });

  it("does not say one moment into a sentence that is being written", async () => {
    const { conversation, waiting, owner } = talking(undefined, false, de);
    conversation.start();
    await owner("Wie weit ist der Build");
    vi.advanceTimersByTime(MOMENT_MS - 200);
    conversation.wrote("Der Build ist", "chef", "t1");
    vi.advanceTimersByTime(400);
    expect(waiting).toEqual([]);
    conversation.wrote(" grün. ", "chef", "t1");
    expect(waiting).toEqual(["Der Build ist grün."]);
  });
});

describe("an answer is said once (dev, 05.12.2026)", () => {
  // As the live connection brought it: the answer's own step also offers choices, so its text is stored after a tool.
  const first = "Am meisten hängt gerade bei den Lieferungen, dort warten zwei auf dein Okay.";
  const second = "Daneben wartet das Ziel auf deine Freigabe.";

  it("does not say the answer again when it is stored after the tool that came with it", () => {
    let answer = newAnswer();
    const said: string[] = [];
    const take = (heard: { answer: Answer; say: string[] }) => {
      answer = heard.answer;
      said.push(...heard.say);
    };
    take(heardEvent(answer, "thinking", { step: 1 }));
    take(heardText(answer, "Ich schau kurz nach, was gerade ansteht."));
    take(heardEvent(answer, "model_result", { step: 1 }));
    take(heardEvent(answer, "tool_call", { tool: "situation", step: 1 }));
    take(heardEvent(answer, "tool_result", { tool: "situation", step: 1 }));
    take(heardEvent(answer, "thinking", { step: 2 }));
    take(heardText(answer, `${first} Daneben wartet`));
    take(heardText(answer, " das Ziel auf deine Freigabe."));
    take(heardEvent(answer, "model_result", { step: 2 }));
    take(heardEvent(answer, "tool_call", { tool: "offer_choices", step: 2 }));
    take(heardEvent(answer, "tool_result", { tool: "offer_choices", step: 2 }));
    take(heardEvent(answer, "message", { text: `${first} ${second}`, step: 2 }));
    expect(said).toEqual(["Ich schau kurz nach, was gerade ansteht.", first, second]);
    expect(answer.done).toBe(true);
  });

  it("still says an answer of a later step that was not written live", () => {
    let answer = newAnswer();
    const said: string[] = [];
    const take = (heard: { answer: Answer; say: string[] }) => {
      answer = heard.answer;
      said.push(...heard.say);
    };
    take(heardText(answer, "Ich schau kurz nach."));
    take(heardEvent(answer, "tool_call", { tool: "situation", step: 1 }));
    take(heardEvent(answer, "thinking", { step: 2 }));
    take(heardEvent(answer, "message", { text: "Ich schau kurz nach. Zwei Tickets sind offen.", step: 2 }));
    expect(said).toEqual(["Ich schau kurz nach.", "Zwei Tickets sind offen."]);
    take(heardEvent(newAnswer(), "message", { text: "Zwei Tickets sind offen.", step: 2 }));
    expect(said.at(-1)).toBe("Zwei Tickets sind offen.");
  });

  it("does not say the answer again when its choice was refused and came rounds later", () => {
    // dev, 05.12.2026: the choice beside the answer was refused three times, the answer stored with the fourth call.
    let answer = newAnswer();
    const said: string[] = [];
    const take = (heard: { answer: Answer; say: string[] }) => {
      answer = heard.answer;
      said.push(...heard.say);
    };
    take(heardEvent(answer, "thinking", { step: 2 }));
    take(heardText(answer, `${first} ${second}`));
    take(heardEvent(answer, "tool_call", { tool: "offer_choices", step: 2 }));
    take(heardEvent(answer, "tool_result", { tool: "offer_choices", ok: true, step: 2 }));
    for (const step of [3, 4]) {
      take(heardEvent(answer, "thinking", { step }));
      take(heardEvent(answer, "model_result", { step }));
      take(heardEvent(answer, "tool_call", { tool: "offer_choices", step }));
      take(heardEvent(answer, "tool_result", { tool: "offer_choices", ok: true, step }));
    }
    take(heardEvent(answer, "message", { text: `${first} ${second}`, step: 4 }));
    expect(said).toEqual([first, second]);
    expect(answer.done).toBe(true);
  });
});
