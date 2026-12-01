import { describe, expect, it } from "vitest";
import { scanClis } from "../tooling/cli/src/coders/inventory.ts";
import { processAlive } from "../tooling/cli/src/lib/process-alive.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CoderVault } from "../tooling/cli/src/coders/vault.ts";
import { loginChoices } from "../tooling/cli/src/commands/node-coder.ts";
import { adoptSignIns, forgetIdentity, identityPlan, upCommand, workplaceLines } from "../tooling/cli/src/commands/node-identity.ts";
import { pairedNodeIds } from "../tooling/cli/src/lib/machine-setup.ts";
import { pairingRefusal, REPLACED_CLOSE_CODE, ResultOutbox, workplaceReport } from "../tooling/cli/src/commands/node.ts";
import { chosen } from "../tooling/cli/src/lib/prompt.ts";

/**
 * Found on 01.12.2026 with the second computer: it was paired and connected, and nothing said that it still needed a
 * coding CLI signed in, or how. The agent, the setup and the sign-in now say it, each with the one command.
 */
describe("a machine that is connected but not yet a workplace", () => {
  it("says at the start what is missing, with the command, and when it is ready", () => {
    expect(workplaceReport("dev", true, []).join("\n")).toContain("In einem zweiten Terminal: pnpm ugur node coder login");
    expect(workplaceReport("prod", true, []).join("\n")).toContain("pnpm ugur node coder login --stage prod");
    expect(workplaceReport("dev", false, ["claude"]).join("\n")).toContain("Docker läuft nicht");
    const ready = workplaceReport("dev", true, ["claude", "codex"]);
    expect(ready[0]).toBe("Programmiert mit deinem Abo: Claude Code, Codex.");
    expect(ready.at(-1)).toContain("Arbeitsbereit");
    expect(workplaceReport("dev", false, []).some((line) => line.includes("Arbeitsbereit"))).toBe(false);
  });

  it("lists what a workplace needs in the order one command provides it", () => {
    const none = workplaceLines({ docker: false, plan: { keep: null, removed: [], extra: [] }, confirmed: true, signedIn: [], running: false });
    expect(none.map((line) => line.ok)).toEqual([false, false, false, false]);
    expect(none[1]?.text).toBe("Noch nicht gekoppelt");
    const ready = workplaceLines({ docker: true, plan: { keep: "d6fd9abe-0000", removed: [], extra: [] }, confirmed: true, signedIn: ["claude"], running: true });
    expect(ready.every((line) => line.ok)).toBe(true);
    expect(ready[1]?.text).toBe("Gekoppelt als Arbeitsplatz d6fd9abe");
    expect(ready[2]?.text).toBe("Abo angemeldet: Claude Code");
    // One name for dev, the default stage; the other stage is named.
    expect([upCommand("dev"), upCommand("prod")]).toEqual(["pnpm ugur node up", "pnpm ugur node up --stage prod"]);
  });

  it("offers the plans to choose from by number, whatever is installed", () => {
    const choices = loginChoices(scanClis({ home: "/nowhere", path: "" }), ["codex"]);
    // A model on this machine joins the list only while its server answers (tests/node-coder-plans.test.ts).
    expect(choices.map((choice) => choice.coder)).toEqual(["claude", "codex", "copilot", "zai"]);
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
  it("pairs a computer that has no identity yet", () => {
    expect(pairingRefusal("dev", [])).toBeNull();
  });

  it("refuses a second identity and names the one command that connects", () => {
    const refusal = pairingRefusal("dev", ["d6fd9abe-5902-40bc-a333-d2176ffbb709"]);
    expect(refusal).toContain("schon gekoppelt (d6fd9abe)");
    expect(refusal).toContain("Verbinden: pnpm ugur node up");
  });
});

/**
 * Found on 01.12.2026: the owner removed both workplaces of his laptop in the Office and the laptop still said
 * "already paired". Removing revokes the node on the platform; the keys stay on the machine. The machine now asks the
 * platform which of its identities count, and what the platform no longer knows is replaced without a flag.
 */
describe("a workplace the Office removed", () => {
  const laptop = [{ id: "5bfeac8d", signIns: 0 }, { id: "d6fd9abe", signIns: 1 }];

  it("is paired again: nothing local counts once the platform says removed", () => {
    const plan = identityPlan(laptop, { "5bfeac8d": "removed", d6fd9abe: "removed" });
    expect(plan).toEqual({ keep: null, removed: ["5bfeac8d", "d6fd9abe"], extra: [] });
    const lines = workplaceLines({ docker: true, plan, confirmed: true, signedIn: [], running: false });
    expect(lines[1]).toEqual({ ok: false, text: "Der Arbeitsplatz dieses Rechners wurde im Office entfernt; er wird neu gekoppelt" });
  });

  it("keeps the identity that still counts, and of two the one with a sign-in", () => {
    expect(identityPlan(laptop, { "5bfeac8d": "removed", d6fd9abe: "active" })).toEqual({ keep: "d6fd9abe", removed: ["5bfeac8d"], extra: [] });
    const twice = identityPlan(laptop, { "5bfeac8d": "active", d6fd9abe: "active" });
    expect(twice).toEqual({ keep: "d6fd9abe", removed: [], extra: ["5bfeac8d"] });
    expect(workplaceLines({ docker: true, plan: twice, confirmed: true, signedIn: ["claude"], running: true }).some((line) => !line.ok && line.text.includes("2-mal gekoppelt"))).toBe(true);
  });

  it("trusts the files while the platform cannot be asked, and says so", () => {
    const plan = identityPlan(laptop, null);
    expect(plan.removed).toEqual([]);
    expect(plan.keep).toBe("d6fd9abe");
    expect(workplaceLines({ docker: true, plan, confirmed: false, signedIn: ["claude"], running: false })[1]?.text).toContain("nicht bestätigt");
  });

  it("takes its sign-in over when the passphrase is the same, and leaves nothing of it behind", async () => {
    const directory = mkdtempSync(join(tmpdir(), "ugur-identity-"));
    try {
      const [old, next] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
      for (const id of [old, next]) writeFileSync(join(directory, `${id}.json`), JSON.stringify({ version: 1, nodeId: id, stage: "dev" }));
      const token = `sk-ant-oat01-${"a".repeat(90)}`;
      expect(await new CoderVault(old, "eine lange Passphrase", directory).write("claude", token)).toBe(true);

      // Another passphrase opens nothing: the CLI is signed in again, the old sign-in is not guessed at.
      expect(await adoptSignIns([old], next, "eine andere Passphrase", directory)).toEqual([]);
      expect(await adoptSignIns([old], next, "eine lange Passphrase", directory)).toEqual(["claude"]);
      expect(await new CoderVault(next, "eine lange Passphrase", directory).read("claude")).toBe(token);

      await forgetIdentity(old, directory);
      expect(pairedNodeIds("dev", directory)).toEqual([next]);
      expect(new CoderVault(old, "", directory).available()).toEqual([]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
