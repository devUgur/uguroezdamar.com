import { describe, expect, it } from "vitest";
import { processAlive } from "../tooling/cli/src/coders/vault.ts";
import { pairingRefusal, REPLACED_CLOSE_CODE, ResultOutbox } from "../tooling/cli/src/commands/node.ts";

/**
 * Found in the proof run of 30.11.2026: two `node connect` processes of the same node took the connection from each
 * other, and the result of a finished job was dropped because its connection was gone. A result now waits for the
 * next connection, and a second process on the same machine does not start.
 */
describe("results of a node that lost its connection", () => {
  it("keeps a result until a connection takes it, in order", () => {
    const outbox = new ResultOutbox();
    outbox.add("first");
    outbox.add("second");
    expect(outbox.flush(() => false)).toBe(0);
    expect(outbox.size).toBe(2);

    const sent: string[] = [];
    expect(outbox.flush((message) => { sent.push(message); return true; })).toBe(2);
    expect(sent).toEqual(["first", "second"]);
    expect(outbox.size).toBe(0);
  });

  it("stops at the first message that cannot be sent and keeps only the newest few", () => {
    const outbox = new ResultOutbox(2);
    for (const message of ["a", "b", "c"]) outbox.add(message);
    const sent: string[] = [];
    expect(outbox.flush((message) => { if (message === "c") return false; sent.push(message); return true; })).toBe(1);
    expect(sent).toEqual(["b"]);
    expect(outbox.size).toBe(1);
  });
});

describe("one process per node", () => {
  it("recognises a living process and ignores a stale or broken lock", () => {
    expect(processAlive(process.pid)).toBe(true);
    expect(processAlive(0)).toBe(false);
    expect(processAlive(Number("kein-pid"))).toBe(false);
    expect(processAlive(2 ** 30)).toBe(false);
    expect(REPLACED_CLOSE_CODE).toBe(4001);
  });
});

describe("one workplace per computer", () => {
  const never = () => false;
  it("pairs a computer that has no identity yet", () => {
    expect(pairingRefusal("dev", [], false, never)).toBeNull();
  });

  it("refuses a second identity and says how to connect, and how to pair the other computer", () => {
    const refusal = pairingRefusal("dev", ["d6fd9abe"], false, never);
    expect(refusal).toContain("schon gekoppelt (d6fd9abe)");
    expect(refusal).toContain("pnpm ugur node start --stage dev");
    expect(refusal).toContain("--replace");
  });

  it("replaces the identity of a removed workplace only while its agent is stopped", () => {
    expect(pairingRefusal("dev", ["a", "b"], true, never)).toBeNull();
    expect(pairingRefusal("dev", ["a", "b"], true, (id) => id === "b")).toContain("läuft noch (b)");
  });
});
