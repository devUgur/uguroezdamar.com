import { describe, expect, it } from "vitest";
import { ago, commands, memory, nodeIdOf, requirements, setupSteps } from "../apps/portal/src/features/machines/setup.ts";
import type { Seat } from "../apps/portal/src/features/machines/types.ts";
import { validPairingCode } from "../tooling/cli/src/commands/node.ts";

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
  it("are three, with the code and the stage in the one command that connects", () => {
    const steps = setupSteps(CODE, "dev");
    expect(steps.map((step) => step.title)).toEqual(["Get the agent", "Connect the machine", "Check that it arrived"]);
    expect(steps[1]!.commands).toEqual([`pnpm ugur node join ${CODE} --stage dev`]);
    expect(setupSteps(CODE, "prod")[1]!.commands[0]).toContain("--stage prod");
    expect(validPairingCode(CODE)).toBe(true);
  });

  it("refuses what is no pairing code before anything is sent", () => {
    for (const wrong of [undefined, "", "kurz", `${CODE};rm -rf`, "A".repeat(60)]) expect(validPairingCode(wrong)).toBe(false);
  });
});

describe("what a machine still needs", () => {
  it("is nothing for a machine that is connected, runs Docker and has Claude Code signed in", () => {
    expect(requirements(seat(), "dev").every((requirement) => requirement.met)).toBe(true);
  });

  it("names each missing piece with the command that fixes it", () => {
    const open = requirements(seat({ status: "offline", capabilities: { containers: false, coders: [] } }), "dev").filter((requirement) => !requirement.met);
    expect(open.map((requirement) => requirement.label)).toEqual(["Connected", "Docker running", "Claude Code signed in"]);
    expect(open[0]!.command).toBe(commands.start("dev"));
    // Composed from its parts: written out, the line looks like an npm access token to GitHub's push protection.
    expect(open[2]!.command).toBe(`${commands.claudeToken}; ${commands.storeToken(nodeIdOf(seat()))}`);
    expect(open[2]!.command).toContain("node coder-token");
    // A machine that never reported counts as not ready, not as ready.
    expect(requirements(seat({ capabilities: null }), "dev").filter((requirement) => !requirement.met)).toHaveLength(2);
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
