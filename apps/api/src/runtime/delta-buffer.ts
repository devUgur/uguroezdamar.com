import type { Env } from "../env.ts";
import { liveViewers } from "../live/presence.ts";
import { hubObjectName } from "../tenancy.ts";
import { DELTA_FLUSH_MS } from "./limits.ts";

/** The end of a sentence with text after it: enough to read, or to say aloud. */
/** How long one answer to "is anyone listening?" holds. */
const LISTENERS_TTL_MS = 5_000;

const SENTENCE_END = /[.!?…:]["”“»)]?\s/u;

/**
 * Collects streamed answer text and sends it to the live hub every DELTA_FLUSH_MS. The first sentence of each step
 * leaves as soon as it has ended: whoever listens to the answer (a spoken conversation, ADR 0060) hears it begin up to
 * a second earlier, for one more message per step.
 */
export class DeltaBuffer {
  private text = "";
  private step = 0;
  /** The first sentence of this step is on its way. */
  private begun = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly env: Env,
    private readonly tenantId: string,
    private readonly agentId: string,
    private readonly threadId: string,
    /** The seat whose developer answers; null for the cloud and every other agent. */
    private readonly seatId: string | null,
  ) {}

  /** The tenant's own hub: a thread's text never goes to another tenant's browsers (ADR 0049). */
  private get hub(): string {
    return hubObjectName(this.tenantId);
  }

  /**
   * Whether anyone listens, read from D1 and read again after LISTENERS_TTL_MS: a browser that opens the chat in the
   * middle of a long stage gets the rest of its text. Nobody connected: the text arrives with the final message.
   */
  private listening: Promise<boolean> | undefined;
  private listeningAt = 0;

  private listeners(): Promise<boolean> {
    const now = Date.now();
    if (!this.listening || now - this.listeningAt > LISTENERS_TTL_MS) {
      this.listeningAt = now;
      this.listening = liveViewers(this.env.DB, this.hub).then((viewers) => viewers.sockets > 0, () => true);
    }
    return this.listening;
  }

  push(step: number, text: string): void {
    if (step !== this.step) {
      if (this.text) void this.flush();
      this.begun = false;
    }
    this.step = step;
    this.text += text;
    if (!this.begun && SENTENCE_END.test(this.text)) {
      this.begun = true;
      void this.flush();
      return;
    }
    this.timer ??= setTimeout(() => void this.flush(), DELTA_FLUSH_MS);
  }

  /**
   * What this step streamed so far is void (a model failed halfway and another one writes the step): the text not yet
   * sent is dropped, and browsers are told to drop what they show of the step.
   */
  restart(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.text = "";
    this.begun = false;
    const message = JSON.stringify({ type: "delta", agentId: this.agentId, threadId: this.threadId, ...(this.seatId ? { seatId: this.seatId } : {}), step: this.step, text: "", reset: true });
    this.sending = this.sending
      .then(async () => ((await this.listeners()) === false ? 0 : this.env.HUB.get(this.hub).broadcast(message)))
      .catch((error) => console.error("delta reset failed", error));
  }

  async flush(): Promise<void> {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.text) {
      const message = JSON.stringify({ type: "delta", agentId: this.agentId, threadId: this.threadId, ...(this.seatId ? { seatId: this.seatId } : {}), step: this.step, text: this.text });
      this.text = "";
      this.sending = this.sending
        .then(async () => ((await this.listeners()) === false ? 0 : this.env.HUB.get(this.hub).broadcast(message)))
        .catch((error) => console.error("delta broadcast failed", error));
    }
    await this.sending;
  }
}
