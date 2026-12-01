import type { Env } from "../env.ts";
import { liveViewers } from "../live/presence.ts";
import { hubObjectName } from "../tenancy.ts";
import { DELTA_FLUSH_MS } from "./limits.ts";

/** Collects streamed answer text and sends it to the live hub every DELTA_FLUSH_MS. */
export class DeltaBuffer {
  private text = "";
  private step = 0;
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

  /** Whether anyone listens; read once per stage from D1. Nobody connected: the text arrives with the final message. */
  private listening: Promise<boolean> | undefined;

  push(step: number, text: string): void {
    this.listening ??= liveViewers(this.env.DB, this.hub).then((viewers) => viewers.sockets > 0, () => true);
    if (step !== this.step && this.text) void this.flush();
    this.step = step;
    this.text += text;
    this.timer ??= setTimeout(() => void this.flush(), DELTA_FLUSH_MS);
  }

  async flush(): Promise<void> {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.text) {
      const message = JSON.stringify({ type: "delta", agentId: this.agentId, threadId: this.threadId, ...(this.seatId ? { seatId: this.seatId } : {}), step: this.step, text: this.text });
      this.text = "";
      this.sending = this.sending
        .then(async () => ((await this.listening) === false ? 0 : this.env.HUB.get(this.hub).broadcast(message)))
        .catch((error) => console.error("delta broadcast failed", error));
    }
    await this.sending;
  }
}
