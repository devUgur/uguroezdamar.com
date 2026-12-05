import { recognitionClass, type Recognition } from "../chat/useVoiceInput";

/** The owner has finished a turn when nothing more is recognised for this long. */
export const TURN_SILENCE_MS = 1_400;
/** A recognition that ends sooner than this did not listen; after this many in a row it is given up. */
const SHORT_END_MS = 400;
const SHORT_ENDS = 3;

const ERRORS: Record<string, string> = {
  "not-allowed": "Das Mikrofon ist nicht erlaubt. Erlaube es in den Einstellungen des Browsers.",
  "service-not-allowed": "Spracherkennung ist in diesem Browser nicht erlaubt.",
  "audio-capture": "Kein Mikrofon gefunden.",
  network: "Die Spracherkennung braucht eine Verbindung.",
  "language-not-supported": "Die Spracherkennung kennt diese Sprache nicht.",
};

/**
 * What one recognition understood, from its results in order. Chrome on Android repeats everything said so far in
 * each new result instead of adding to it; a result that begins with what is already there replaces it.
 */
export function spokenOf(transcripts: readonly string[]): string {
  let said = "";
  for (const transcript of transcripts) {
    const next = transcript.trim();
    if (!next) continue;
    if (!said || next.toLowerCase().startsWith(said.toLowerCase())) said = next;
    else said = `${said} ${next}`;
  }
  return said;
}

export interface ListenerHandlers {
  /** What is understood so far, after every word. */
  onHeard: (text: string) => void;
  /** The owner said this and has stopped speaking. */
  onTurn: (text: string) => void;
  /** Heard while the partner has the turn: his own voice from the loudspeaker, or the owner speaking into it. */
  onOverheard: (text: string) => void;
  /** Listening ended for a reason the owner has to know. */
  onError: (message: string) => void;
}

/**
 * Listens to the owner with the browser's speech recognition, one turn at a time. Browsers end a recognition on their
 * own after a pause or a while; as long as a turn is wanted it starts again and keeps what was said. A turn ends by
 * silence, not by the browser's own idea of a final result, which Safari reports late or not at all.
 *
 * While the partner has the turn it can go on listening without taking turns (`overhear`): what it hears then is
 * only passed on, for whoever can tell the owner's voice from the partner's.
 */
export class Listener {
  private recognition: Recognition | null = null;
  /** turn: the owner's turn, ended by silence. overhear: the partner's turn, nothing ends by silence. */
  private mode: "off" | "turn" | "overhear" = "off";
  /** What earlier recognitions of this turn understood. */
  private before = "";
  private said = "";
  private silence: ReturnType<typeof setTimeout> | undefined;
  private shortEnds = 0;

  constructor(private readonly handlers: ListenerHandlers, private readonly language: () => string) {}

  static supported(): boolean {
    return recognitionClass() !== null;
  }

  get listening(): boolean {
    return this.mode !== "off";
  }

  /**
   * Begins a turn of the owner; `said` is what he said already, into the partner's words. The first call has to come
   * from a tap or a key: browsers ask for the microphone only then.
   */
  start(said = ""): void {
    if (this.mode === "turn") return;
    this.mode = "turn";
    this.before = said.trim();
    this.said = "";
    this.shortEnds = 0;
    // What a recognition heard of the partner is not the owner's: a turn begins with a new one.
    this.close();
    this.open();
    if (this.before) this.silence = setTimeout(() => this.turn(), TURN_SILENCE_MS);
  }

  /** Listens on while the partner has the turn; nothing heard is a turn. */
  overhear(): void {
    if (this.mode === "overhear") return;
    this.mode = "overhear";
    clearTimeout(this.silence);
    this.before = "";
    this.said = "";
    this.shortEnds = 0;
    this.close();
    this.open();
  }

  /** Ends listening without a turn. */
  stop(): void {
    this.mode = "off";
    clearTimeout(this.silence);
    this.close();
  }

  private close(): void {
    const recognition = this.recognition;
    this.recognition = null;
    recognition?.abort();
  }

  private text(): string {
    return [this.before, this.said].filter(Boolean).join(" ").trim();
  }

  private open(): void {
    const Speech = recognitionClass();
    if (!Speech) return this.fail("Dieser Browser kann nicht zuhören.");
    const recognition = new Speech();
    recognition.lang = this.language();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      if (this.recognition !== recognition) return;
      this.said = spokenOf(Array.from(event.results, (result) => result[0]?.transcript ?? ""));
      if (this.mode === "overhear") return this.handlers.onOverheard(this.said);
      this.handlers.onHeard(this.text());
      clearTimeout(this.silence);
      if (this.text()) this.silence = setTimeout(() => this.turn(), TURN_SILENCE_MS);
    };
    recognition.onerror = (event) => {
      if (this.recognition !== recognition) return;
      // Nothing heard, or ended by us: the end that follows starts it again where a turn is still wanted.
      if (event.error === "no-speech" || event.error === "aborted") return;
      this.fail(ERRORS[event.error] ?? "Zuhören fehlgeschlagen.");
    };
    recognition.onend = () => {
      if (this.recognition !== recognition) return;
      this.recognition = null;
      if (this.mode === "off") return;
      // A recognition that ends right after it began, again and again, will not listen: say so instead of spinning.
      this.shortEnds = Date.now() - openedAt < SHORT_END_MS ? this.shortEnds + 1 : 0;
      if (this.shortEnds >= SHORT_ENDS) return this.fail("Der Browser hört nicht zu. Tippe noch einmal auf Sprechen.");
      // A turn keeps what was said before the browser ended; of the partner's turn only what is heard now counts.
      this.before = this.mode === "turn" ? this.text() : "";
      this.said = "";
      this.open();
    };
    const openedAt = Date.now();
    this.recognition = recognition;
    try {
      recognition.start();
    } catch {
      this.fail("Zuhören konnte nicht beginnen.");
    }
  }

  private turn(): void {
    const text = this.text();
    this.stop();
    if (text) this.handlers.onTurn(text);
  }

  private fail(message: string): void {
    this.stop();
    this.handlers.onError(message);
  }
}
