import { describe, expect, it } from "vitest";
import { scanClis } from "../tooling/cli/src/coders/inventory.ts";
import { processAlive } from "../tooling/cli/src/coders/vault.ts";
import { workplaceChecks } from "../tooling/cli/src/commands/doctor.ts";
import { loginChoices } from "../tooling/cli/src/commands/node-coder.ts";
import { pairingRefusal, REPLACED_CLOSE_CODE, ResultOutbox, workplaceReport } from "../tooling/cli/src/commands/node.ts";
import { chosen } from "../tooling/cli/src/lib/prompt.ts";

/**
 * Found on 01.12.2026 with the second computer: it was paired and connected, and nothing said that it still needed a
 * coding CLI signed in, or how. The agent, the setup and the sign-in now say it, each with the one command.
 */
describe("a machine that is connected but not yet a workplace", () => {
  it("says at the start what is missing, with the command, and when it is ready", () => {
    expect(workplaceReport("dev", true, []).join("\n")).toContain("pnpm ugur node coder login --stage dev");
    expect(workplaceReport("dev", false, ["claude"]).join("\n")).toContain("Docker läuft nicht");
    const ready = workplaceReport("dev", true, ["claude", "codex"]);
    expect(ready[0]).toBe("Programmiert mit deinem Abo: Claude Code, Codex.");
    expect(ready.at(-1)).toContain("Arbeitsbereit");
    expect(workplaceReport("dev", false, []).some((line) => line.includes("Arbeitsbereit"))).toBe(false);
  });

  it("lists what a workplace needs in the order it is set up, each with its command", () => {
    const open = workplaceChecks("dev", { docker: false, nodeIds: [], signedIn: 0 });
    expect(open.map((check) => check.ok)).toEqual([false, false, false]);
    expect(open[1]?.hint).toBe("pnpm ugur node join --stage dev");
    // The sign-in comes after the pairing: before it there is no node to sign in for.
    expect(open[2]?.hint).toBe("nach dem Koppeln");
    const paired = workplaceChecks("dev", { docker: true, nodeIds: ["n1"], signedIn: 0 });
    expect(paired.map((check) => check.ok)).toEqual([true, true, false]);
    expect(paired[2]?.hint).toBe("pnpm ugur node coder login --stage dev");
    expect(workplaceChecks("dev", { docker: true, nodeIds: ["n1"], signedIn: 1 }).every((check) => check.ok)).toBe(true);
  });

  it("offers the three plans to choose from by number, whatever is installed", () => {
    const choices = loginChoices(scanClis({ home: "/nowhere", path: "" }), ["codex"]);
    expect(choices.map((choice) => choice.coder)).toEqual(["claude", "codex", "copilot"]);
    expect(choices[0]?.text).toContain("noch nicht angemeldet");
    expect(choices[1]?.text).toContain("für diesen Rechner angemeldet");
    expect([chosen("2", 3), chosen(" 3 ", 3), chosen("", 3), chosen("4", 3), chosen("claude", 3)]).toEqual([1, 2, null, null, null]);
  });
});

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
