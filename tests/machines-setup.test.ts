import { describe, expect, it } from "vitest";
import { ago, coderStates, commands, memory, nodeIdOf, requirements, setupSteps, USER_CODE } from "../apps/portal/src/features/machines/setup.ts";
import type { Seat } from "../apps/portal/src/features/machines/types.ts";
import { portalOrigin, validPairingCode } from "../tooling/cli/src/commands/node.ts";

/**
 * Connecting a machine without looking anything up: the portal shows the steps with the one-time code filled in, and
 * for a machine that is not ready yet exactly the command that fixes it. The CLI accepts the code as the portal
 * prints it.
 */
const CODE = "A".repeat(43);
const seat = (over: Partial<Seat> = {}): Seat => ({
  id: "node:d6fd9abe-5902-40bc-a333-d2176ffbb709",
  kind: "node",
  name: "Desktop",
  status: "online",
  occupant: { id: "developer@node:d6fd9abe-5902-40bc-a333-d2176ffbb709", role: "developer", name: "Developer · Desktop" },
  device: { platform: "win32", logicalCpus: 20, memoryBytes: 34 * 1024 ** 3 },
  capabilities: { containers: true, coders: ["claude"] },
  projectId: null,
  lastSeenAt: 1_000,
  jobs: [],
  recent: [],
  ...over,
});

describe("the steps for a new machine", () => {
  it("are three, and the one command that connects names the stage and this portal", () => {
    const steps = setupSteps("dev", "http://localhost:3101");
    expect(steps.map((step) => step.title)).toEqual(["Get the agent", "Start the connection", "Approve in the browser"]);
    expect(steps[1]!.commands).toEqual(["pnpm ugur node up --stage dev --portal http://localhost:3101"]);
    expect(setupSteps("prod", "https://portal.uguroezdamar.com")[1]!.commands[0]).toContain("--stage prod --portal https://portal.uguroezdamar.com");
    // Nothing secret stands in a command any more: the approval happens in the browser.
    expect(JSON.stringify(steps)).not.toMatch(/[A-Za-z0-9_-]{40,}/);
  });

  it("opens only a portal over https, or one on this machine", () => {
    expect(portalOrigin("prod")).toBe("https://portal.uguroezdamar.com");
    expect(portalOrigin("dev", "http://localhost:3101/settings")).toBe("http://localhost:3101");
    expect(portalOrigin("dev", "https://example.org/x?y=1")).toBe("https://example.org");
    for (const wrong of ["http://example.org", "javascript:alert(1)", "https://user:pw@example.org", "kein url"]) expect(portalOrigin("dev", wrong)).toBeNull();
  });

  it("accepts the short code as the machine shows it and a one-time pairing code as before", () => {
    expect("BCDF-2345").toMatch(USER_CODE);
    for (const wrong of ["bcdf-2345", "BCDF2345", "AEIO-0101", "BCDF-23456"]) expect(wrong).not.toMatch(USER_CODE);
    expect(validPairingCode(CODE)).toBe(true);
    for (const wrong of [undefined, "", "kurz", `${CODE};rm -rf`, "A".repeat(60)]) expect(validPairingCode(wrong)).toBe(false);
  });
});

describe("what a machine still needs", () => {
  it("is nothing for a machine that is connected, runs Docker and has Claude Code signed in", () => {
    expect(requirements(seat(), "dev").every((requirement) => requirement.met)).toBe(true);
  });

  it("names each missing piece with the command that fixes it", () => {
    const open = requirements(seat({ status: "offline", capabilities: { containers: false, coders: [] } }), "dev").filter((requirement) => !requirement.met);
    expect(open.map((requirement) => requirement.label)).toEqual(["Connected", "Docker running", "A coding CLI signed in"]);
    expect(open[0]!.command).toBe(commands.start("dev"));
    expect(open[2]!.command).toBe(`pnpm ugur node coder login claude ${nodeIdOf(seat())} --stage dev`);
    // A machine that never reported counts as not ready, not as ready.
    expect(requirements(seat({ capabilities: null }), "dev").filter((requirement) => !requirement.met)).toHaveLength(2);
  });
});

describe("the plans of a machine", () => {
  it("shows what is signed in for the node, and for the rest the command, whatever the desktop has", () => {
    const states = coderStates(seat({ capabilities: { containers: true, coders: ["claude"], clis: [{ id: "codex", desktopLogin: true }] } }), "dev");
    expect(states.slice(0, 3).map(({ id, signedIn, found }) => ({ id, signedIn, found }))).toEqual([
      { id: "claude", signedIn: true, found: false },
      { id: "codex", signedIn: false, found: true },
      { id: "copilot", signedIn: false, found: false },
    ]);
    expect(states[1]!.command).toBe(`pnpm ugur node coder login codex ${nodeIdOf(seat())} --stage dev`);
    // Any one CLI makes the machine ready.
    expect(requirements(seat({ capabilities: { containers: true, coders: ["codex"] } }), "dev").every((requirement) => requirement.met)).toBe(true);
  });
});

describe("small readings", () => {
  it("shows the node id, memory and age plainly", () => {
    expect(nodeIdOf(seat())).toBe("d6fd9abe-5902-40bc-a333-d2176ffbb709");
    expect(memory(34 * 1024 ** 3)).toBe("34 GB");
    expect(memory(null)).toBeNull();
    expect(ago(null)).toBe("never");
    expect(ago(1_000, 1_030)).toBe("just now");
    expect(ago(1_000, 1_000 + 600)).toBe("10 min ago");
    expect(ago(1_000, 1_000 + 7_200)).toBe("2 h ago");
  });
});
