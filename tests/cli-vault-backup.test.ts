import { describe, expect, it } from "vitest";
import type { BackupPayload, BackupVariable } from "../apps/api/src/variables/backup-format.ts";
import { outsideRepository } from "../tooling/cli/src/commands/vars-backup.ts";
import { compare, restorePlan } from "../tooling/cli/src/lib/vault-restore.ts";

/** `pnpm ugur vars backup` (ADR 0075): what a restore does and what a verification finds, without the API. */
const variable = (over: Partial<BackupVariable>): BackupVariable => ({ ownerKind: "project", ownerId: "shop", name: "KEY", stage: "all", kind: "secret", test: false, version: 1, note: null, value: "wert", history: [], ...over });

const payload: BackupPayload = {
  projects: [
    { id: "shop", key: "SHP", name: "Shop" },
    { id: "gone", key: null, name: "Gelöscht" },
  ],
  groups: [
    { id: "g-sentry", name: "Sentry", note: null },
    { id: "g-stripe", name: "Stripe Test", note: "Sandbox" },
  ],
  attachments: [
    { projectId: "shop", groupId: "g-stripe", position: 1 },
    { projectId: "shop", groupId: "g-sentry", position: 0 },
  ],
  variables: [variable({ name: "DATABASE_URL", stage: "production", version: 3 }), variable({ ownerId: "gone", name: "OLD" }), variable({ ownerKind: "group", ownerId: "g-sentry", name: "SENTRY_DSN" })],
};

describe("pnpm ugur vars backup", () => {
  it("plans a restore into an empty vault: groups, values, then the order of a project's groups", () => {
    const plan = restorePlan(payload, { projects: ["shop"], groups: [], attached: {} });
    expect(plan.steps.map((step) => (step.kind === "group" ? `group ${step.name}` : step.kind === "set" ? `set ${step.variable.name}` : `attach ${step.projectId} ${step.backupGroupIds.join(",")}`))).toEqual([
      "group Sentry",
      "group Stripe Test",
      "set DATABASE_URL",
      "set SENTRY_DSN",
      "attach shop g-sentry,g-stripe",
    ]);
    // A project the API no longer knows is named, and its values stay out.
    expect(plan.missingProjects).toEqual([{ id: "gone", name: "Gelöscht", variables: 1 }]);
  });

  it("creates no group that exists by name and leaves a matching order alone", () => {
    const live = { projects: ["shop"], groups: [{ id: "live-sentry", name: "sentry" }, { id: "live-stripe", name: "Stripe Test" }], attached: { shop: ["live-sentry", "live-stripe"] } };
    expect(restorePlan(payload, live).steps.map((step) => step.kind)).toEqual(["set", "set"]);
    expect(restorePlan(payload, { ...live, attached: { shop: ["live-stripe", "live-sentry"] } }).steps.map((step) => step.kind)).toEqual(["set", "set", "attach"]);
  });

  it("compares a backup with the live vault by owner, name, stage and version", () => {
    const live = new Map([
      ["project:shop", [{ name: "DATABASE_URL", stage: "production", version: 4 }, { name: "NEW_ONE", stage: "all", version: 1 }]],
      ["group:Sentry", [{ name: "SENTRY_DSN", stage: "all", version: 1 }]],
    ]);
    expect(compare(payload, live)).toEqual([
      { owner: "project:gone", name: "OLD", stage: "all", kind: "missing" },
      { owner: "project:shop", name: "DATABASE_URL", stage: "production", kind: "version" },
      { owner: "project:shop", name: "NEW_ONE", stage: "all", kind: "extra" },
    ]);
    expect(JSON.stringify(compare(payload, live))).not.toContain("wert");
  });

  it("keeps key files and copies out of the repository", () => {
    const root = process.platform === "win32" ? "C:\\work\\repo" : "/work/repo";
    const inside = process.platform === "win32" ? "C:\\work\\repo\\docs\\key.json" : "/work/repo/docs/key.json";
    const outside = process.platform === "win32" ? "C:\\work\\keys\\key.json" : "/work/keys/key.json";
    expect(outsideRepository(inside, root)).toBeNull();
    expect(outsideRepository(outside, root)).toBe(outside);
  });
});
