import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { DeltaBuffer } from "../apps/api/src/runtime/delta-buffer.ts";
import { DELTA_FLUSH_MS } from "../apps/api/src/runtime/limits.ts";

/**
 * The answer's text on its way to the browsers: collected and sent in pieces, so a streamed answer does not become a
 * message per token. The first sentence of a step does not wait: a spoken conversation says it as soon as it is there.
 */
function buffering() {
  const sent: { step: number; text: string }[] = [];
  const env = {
    // Nobody can be counted: then somebody may be listening.
    DB: { prepare: () => { throw new Error("no database in this test"); } },
    HUB: { get: () => ({ broadcast: async (message: string) => void sent.push(JSON.parse(message) as { step: number; text: string }) }) },
  } as unknown as Env;
  return { sent, buffer: new DeltaBuffer(env, "owner", "chef", "t1", null) };
}

describe("the live text of an answer", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("is sent in pieces, not token by token", async () => {
    const { sent, buffer } = buffering();
    for (const token of ["Ich ", "schaue ", "gerade ", "nach"]) buffer.push(1, token);
    await vi.advanceTimersByTimeAsync(DELTA_FLUSH_MS - 1);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toEqual([{ type: "delta", agentId: "chef", threadId: "t1", step: 1, text: "Ich schaue gerade nach" }]);
  });

  it("sends the first sentence of a step as soon as it has ended, and the rest in pieces again", async () => {
    const { sent, buffer } = buffering();
    buffer.push(1, "Der Build ");
    buffer.push(1, "ist grün.");
    await vi.advanceTimersByTimeAsync(0);
    // The mark alone does not end it: "3." may go on as "3.5".
    expect(sent).toEqual([]);
    buffer.push(1, " Der ");
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map((delta) => delta.text)).toEqual(["Der Build ist grün. Der "]);

    buffer.push(1, "Deploy läuft. Danach ");
    buffer.push(1, "kommt der Test. ");
    await vi.advanceTimersByTimeAsync(DELTA_FLUSH_MS - 1);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent.map((delta) => delta.text)).toEqual(["Der Build ist grün. Der ", "Deploy läuft. Danach kommt der Test. "]);
  });

  it("begins anew with every step, and loses nothing at the end", async () => {
    const { sent, buffer } = buffering();
    buffer.push(1, "Ich sehe nach. ");
    buffer.push(1, "Moment");
    buffer.push(2, "Gefunden! Es ");
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map((delta) => [delta.step, delta.text])).toEqual([
      [1, "Ich sehe nach. "],
      [1, "Moment"],
      [2, "Gefunden! Es "],
    ]);
    buffer.push(2, "lag am Cache");
    await buffer.flush();
    expect(sent.at(-1)).toMatchObject({ step: 2, text: "lag am Cache" });
    // Nothing waits any more.
    await vi.advanceTimersByTimeAsync(DELTA_FLUSH_MS * 2);
    expect(sent).toHaveLength(4);
  });
});
