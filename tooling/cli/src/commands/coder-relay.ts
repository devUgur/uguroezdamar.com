import type { CoderItem } from "./coder-stream.ts";
import type { CoderTranscript } from "./node-implement.ts";

/**
 * Sends a coder's transcript over the node's socket in small bundles (ADR 0049): items at most every second or every
 * 40 items, text deltas every 300 ms. Each bundle is one Durable Object request on the platform, so a chatty CLI does
 * not turn into hundreds of requests. Without an open socket the bundle is dropped: the transcript is a view, the
 * job's result still travels through the outbox.
 */
const ITEMS_EVERY_MS = 1_000;
const DELTA_EVERY_MS = 300;
const MAX_ITEMS = 40;

export interface TranscriptRelay extends CoderTranscript {
  /** Sends whatever waits; call when the coding run ends. */
  flush(): void;
}

export function transcriptRelay(jobId: string, send: (message: string) => void): TranscriptRelay {
  const items: CoderItem[] = [];
  let delta = "";
  let itemTimer: ReturnType<typeof setTimeout> | undefined;
  let deltaTimer: ReturnType<typeof setTimeout> | undefined;

  const sendDelta = () => {
    clearTimeout(deltaTimer);
    deltaTimer = undefined;
    if (!delta) return;
    send(JSON.stringify({ type: "job_delta", id: jobId, text: delta }));
    delta = "";
  };
  const sendItems = () => {
    clearTimeout(itemTimer);
    itemTimer = undefined;
    // Text written before a tool call must reach the view before the call itself.
    sendDelta();
    while (items.length) send(JSON.stringify({ type: "job_transcript", id: jobId, items: items.splice(0, MAX_ITEMS) }));
  };

  return {
    items(next) {
      items.push(...next);
      if (items.length >= MAX_ITEMS) sendItems();
      else itemTimer ??= setTimeout(sendItems, ITEMS_EVERY_MS);
    },
    delta(text) {
      delta += text;
      deltaTimer ??= setTimeout(sendDelta, DELTA_EVERY_MS);
    },
    flush: sendItems,
  };
}
