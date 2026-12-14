import { describe, expect, it } from "vitest";
import { beginRotation, blockers, CURRENT, finishRotation, PREVIOUS, type SecretPorts, type StageReport } from "../tooling/cli/src/lib/key-rotation.ts";

/** `pnpm ugur api keys` (ADR 0076): the order of a rotation. No failure in between may cost the old secret. */
function world(start: Record<string, string>, failing: Partial<Record<"write" | "deploySet" | "remove" | "deployRemove", string>> = {}) {
  const store = new Map(Object.entries(start));
  const deploy = new Map(Object.entries(start));
  const ports: SecretPorts = {
    read: (name) => store.get(name) ?? null,
    write: (name, value) => (failing.write === value ? false : (store.set(name, value), true)),
    remove: (name) => (failing.remove === name ? false : (store.delete(name), true)),
    deploySet: (name, value) => (failing.deploySet === `${name}=${value}` ? false : (deploy.set(name, value), true)),
    deployRemove: (name) => (failing.deployRemove === name ? false : (deploy.delete(name), true)),
    random: () => "new-secret",
  };
  /** Wherever a value sealed under "old-secret" could be read from: the old secret is still known to that side. */
  const knows = (side: Map<string, string>) => [...side.values()].includes("old-secret");
  return { ports, store, deploy, knows };
}

const ready: StageReport[] = [
  { stage: "dev", reachable: true, rotating: true, previous: 0, unreadable: 0 },
  { stage: "prod", reachable: true, rotating: true, previous: 0, unreadable: 0 },
];

describe("pnpm ugur api keys", () => {
  it("keeps the old secret as the previous one before the new one takes its place", () => {
    const w = world({ [CURRENT]: "old-secret" });
    const outcome = beginRotation(w.ports);
    expect(outcome.ok).toBe(true);
    expect(Object.fromEntries(w.store)).toEqual({ [CURRENT]: "new-secret", [PREVIOUS]: "old-secret" });
    expect(Object.fromEntries(w.deploy)).toEqual({ [CURRENT]: "new-secret", [PREVIOUS]: "old-secret" });
    expect(outcome.done.join(" ")).not.toMatch(/old-secret|new-secret/);
  });

  it("never loses the old secret, whichever step fails", () => {
    const failures = [{ write: "old-secret" }, { deploySet: `${PREVIOUS}=old-secret` }, { write: "new-secret" }, { deploySet: `${CURRENT}=new-secret` }];
    for (const failing of failures) {
      const w = world({ [CURRENT]: "old-secret" }, failing);
      const outcome = beginRotation(w.ports);
      expect(outcome.ok, JSON.stringify(failing)).toBe(false);
      // The store and the deploy copy still agree on the secret in use, and it is the old one.
      expect(w.store.get(CURRENT), JSON.stringify(failing)).toBe("old-secret");
      expect(w.deploy.get(CURRENT), JSON.stringify(failing)).toBe("old-secret");
      expect(w.knows(w.store) && w.knows(w.deploy)).toBe(true);
    }
  });

  it("refuses a second rotation on top of an open one, and one without a secret", () => {
    const open = world({ [CURRENT]: "new-secret", [PREVIOUS]: "old-secret" });
    expect(beginRotation(open.ports)).toMatchObject({ ok: false, done: [] });
    expect(Object.fromEntries(open.store)).toEqual({ [CURRENT]: "new-secret", [PREVIOUS]: "old-secret" });
    expect(beginRotation(world({}).ports)).toMatchObject({ ok: false, done: [] });
  });

  it("lets the previous secret go only when both stages run on the new one and hold nothing under the old", () => {
    expect(blockers(ready)).toEqual([]);
    const cases: StageReport[] = [
      { stage: "prod", reachable: false, rotating: false, previous: 0, unreadable: 0 },
      { stage: "prod", reachable: true, rotating: false, previous: 0, unreadable: 0 },
      { stage: "prod", reachable: true, rotating: true, previous: 4, unreadable: 0 },
      { stage: "prod", reachable: true, rotating: true, previous: 0, unreadable: 1 },
    ];
    for (const prod of cases) {
      const w = world({ [CURRENT]: "new-secret", [PREVIOUS]: "old-secret" });
      const outcome = finishRotation(w.ports, [ready[0] as StageReport, prod]);
      expect(outcome.ok, JSON.stringify(prod)).toBe(false);
      expect(w.store.get(PREVIOUS)).toBe("old-secret");
      expect(w.deploy.get(PREVIOUS)).toBe("old-secret");
    }
  });

  it("removes the previous secret from the deploy copy first and from the store last", () => {
    const w = world({ [CURRENT]: "new-secret", [PREVIOUS]: "old-secret" });
    expect(finishRotation(w.ports, ready)).toMatchObject({ ok: true });
    expect(Object.fromEntries(w.store)).toEqual({ [CURRENT]: "new-secret" });
    expect(Object.fromEntries(w.deploy)).toEqual({ [CURRENT]: "new-secret" });
    // The deploy copy could not be removed: the store keeps the secret, so it can be handed out again.
    const stuck = world({ [CURRENT]: "new-secret", [PREVIOUS]: "old-secret" }, { deployRemove: PREVIOUS });
    expect(finishRotation(stuck.ports, ready).ok).toBe(false);
    expect(stuck.store.get(PREVIOUS)).toBe("old-secret");
    expect(finishRotation(world({ [CURRENT]: "new-secret" }).ports, ready)).toMatchObject({ ok: true });
  });
});
