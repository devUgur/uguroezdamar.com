import { pickVoice } from "./voices";

export interface SpeakerHandlers {
  /** The sentence being said at this moment. */
  onSaying: (text: string) => void;
  /** Everything handed over has been said. */
  onDrained: () => void;
}

/** A little faster than the browsers' default, which drags in conversation. */
const RATE = 1.05;

/**
 * Says sentences aloud with the browser's own voices, in order, one person at a time. This is the voice without a
 * provider of ADR 0060 ("BrowserSpeech"): free, on the device, of the quality the device has. A voice from the server
 * takes its place behind the same four calls.
 */
export class Speaker {
  /** Sentences handed over and not finished yet. */
  private waiting = 0;
  /** Counts the cancellations: what was handed over before the last one no longer reports. */
  private generation = 0;

  constructor(private readonly handlers: SpeakerHandlers, private readonly language: () => string) {}

  static supported(): boolean {
    return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
  }

  get speaking(): boolean {
    return this.waiting > 0;
  }

  /**
   * Has to run in the tap that begins the conversation: Safari lets a page speak only after it spoke once in a tap,
   * and Chrome loads its voices only when asked.
   */
  unlock(): void {
    if (!Speaker.supported()) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.getVoices();
    const silent = new SpeechSynthesisUtterance(" ");
    silent.volume = 0;
    window.speechSynthesis.speak(silent);
  }

  /** Says `text` after what is already waiting, in the voice of `person`. */
  say(text: string, person: string): void {
    if (!Speaker.supported() || !text.trim()) return;
    const language = this.language();
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = pickVoice(window.speechSynthesis.getVoices(), language, person);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? language;
    utterance.rate = RATE;
    const generation = this.generation;
    const finished = () => {
      if (generation !== this.generation) return;
      this.waiting -= 1;
      if (this.waiting <= 0) {
        this.waiting = 0;
        this.handlers.onDrained();
      }
    };
    utterance.onstart = () => generation === this.generation && this.handlers.onSaying(text);
    utterance.onend = finished;
    utterance.onerror = finished;
    this.waiting += 1;
    window.speechSynthesis.speak(utterance);
  }

  /** Silence at once; nothing that was waiting is said, and nothing of it reports. */
  cancel(): void {
    this.generation += 1;
    this.waiting = 0;
    if (Speaker.supported()) window.speechSynthesis.cancel();
  }
}
