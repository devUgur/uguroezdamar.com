import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { commands, connectSteps, missing, USER_CODE } from "../apps/office/src/features/machines/setup.ts";
import { codersText, deviceText, memoryText, MODEL_RULE, readinessOf, READY_LABEL, seenText, twinText } from "../apps/office/src/lib/seat.ts";
import type { Seat } from "../apps/office/src/features/machines/types.ts";
import { cellText } from "../apps/office/src/features/data/format.ts";
import { isCurrent, OVERVIEW, SECTIONS, SETTINGS } from "../apps/office/src/lib/settingsMenu.ts";
import { limitOf, permissionsIn, writes, type Policies } from "../apps/office/src/lib/permissions.ts";
import { portalOrigin } from "../tooling/cli/src/commands/node.ts";

const session = vi.hoisted(() => ({ current: null as { email: string; canManage: boolean } | null }));
vi.mock("../apps/office/src/adapters/session", () => ({ getCurrentSession: async () => session.current }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

/** The settings of the office (ADR 0050). */
const seat = (over: Partial<Seat> = {}): Seat => ({
  id: "node:d6fd9abe-5902-40bc-a333-d2176ffbb709",
  kind: "node",
  name: "Desktop",
  status: "online",
  occupant: { id: "developer", role: "developer", name: "Entwickler · Desktop" },
  device: { platform: "win32", logicalCpus: 20, memoryBytes: 32 * 1024 ** 3 },
  capabilities: { containers: true, coders: ["claude"] },
  projectId: null,
  lastSeenAt: 1,
  jobs: [],
  recent: [],
  ...over,
});

describe("the menu", () => {
  it("leads only to pages that exist", () => {
    const missingPages = [OVERVIEW, ...SECTIONS]
      .map((section) => `../apps/office/app/(office)${section.path}/page.tsx`)
      .filter((file) => !existsSync(resolve(import.meta.dirname, file)));
    expect(missingPages).toEqual([]);
  });

  it("names every section with one word and says in a line what is inside", () => {
    expect(SETTINGS.map((group) => [group.label, group.sections.map((section) => section.label)])).toEqual([
      ["Arbeit", ["Projekte", "Team", "Berechtigungen", "Wissen", "Qualität"]],
      ["Ressourcen", ["Verbindungen", "Modelle", "Werkzeuge", "Skills", "Variablen", "Rechner", "Aktivität", "Verbrauch"]],
      ["Office", ["Benachrichtigungen", "Daten", "Darstellung"]],
    ]);
    for (const section of SECTIONS) {
      expect(section.label).toMatch(/^[A-ZÄÖÜ][a-zäöüß]+$/);
      expect(section.hint.length).toBeGreaterThan(15);
    }
    expect(new Set(SECTIONS.map((section) => section.path)).size).toBe(SECTIONS.length);
  });

  it("marks a section on its own pages, and the overview only on itself", () => {
    expect(isCurrent({ path: "/settings/data" }, "/settings/data/tasks")).toBe(true);
    expect(isCurrent({ path: "/settings" }, "/settings/data")).toBe(false);
    expect(isCurrent({ path: "/settings/data" }, "/settings/database")).toBe(false);
  });
});

describe("who may do what without the owner (ADR 0054)", () => {
  const allow = { manual: "approve", balanced: "allow", high: "allow", max: "allow" } as const;
  const policies: Policies = {
    levels: ["manual", "balanced", "high", "max"],
    classes: [
      { id: "read", label: "Lesen", levels: { manual: "allow", balanced: "allow", high: "allow", max: "allow" }, hard: false },
      { id: "branch", label: "Commit", levels: allow, hard: false },
      { id: "pr", label: "Pull Request", levels: { ...allow, balanced: "approve" }, hard: false },
      { id: "project", label: "Repository anlegen", levels: { manual: "approve", balanced: "approve", high: "approve", max: "approve" }, hard: true },
    ],
    automations: [{ id: "local", label: "Auf deinen Rechnern", from: "high", below: "Sonst die Cloud.", never: null }],
    projects: [{ projectId: "a", level: "high", version: 2, updatedBy: null }, { projectId: "b", level: "balanced", version: 1, updatedBy: null }],
    agents: [{ id: "chef", classes: ["read", "branch", "pr", "project"] }, { id: "developer", classes: ["read", "branch", "pr"] }, { id: "reviewer", classes: ["read"] }],
    limits: [{ agentId: "chef", projectId: null, level: "manual", version: 1 }, { agentId: "chef", projectId: "b", level: "balanced", version: 3 }],
  };

  it("gives everybody the level of the project, with what follows from it", () => {
    expect(permissionsIn(policies, "developer", "a")).toMatchObject({ level: "high", limitedBy: null, alone: ["Lesen", "Commit", "Pull Request"], asks: [], always: [] });
    expect(permissionsIn(policies, "developer", "b")).toMatchObject({ level: "balanced", alone: ["Lesen", "Commit"], asks: ["Pull Request"] });
    // Local work is the developer's, and only from its level on.
    expect(permissionsIn(policies, "developer", "a")?.automations).toMatchObject([{ id: "local", on: true }]);
    expect(permissionsIn(policies, "developer", "b")?.automations[0]).toMatchObject({ on: false, note: "Ab Stufe „Hoch“. Sonst die Cloud." });
    expect(permissionsIn(policies, "chef", "a")?.automations).toEqual([]);
    expect(permissionsIn(policies, "developer", "gibt-es-nicht")).toBeNull();
  });

  it("holds one employee below it, the limit of the project before the one for all, and never above", () => {
    expect(permissionsIn(policies, "chef", "a")).toMatchObject({ projectLevel: "high", level: "manual", limitedBy: "all", alone: ["Lesen"], asks: ["Commit", "Pull Request"], always: ["Repository anlegen"] });
    // In b the limit of the project counts, and it equals the project: nothing is narrowed there.
    expect(limitOf(policies, "chef", "b")).toMatchObject({ level: "balanced", version: 3 });
    expect(permissionsIn(policies, "chef", "b")).toMatchObject({ level: "balanced", limitedBy: null });
    const lifted: Policies = { ...policies, limits: [{ agentId: "developer", projectId: null, level: "max", version: 1 }] };
    expect(permissionsIn(lifted, "developer", "b")).toMatchObject({ level: "balanced", limitedBy: null });
  });

  it("knows who writes at all, and treats an API that does not say it as before", () => {
    expect([writes(policies, "chef"), writes(policies, "reviewer")]).toEqual([true, false]);
    const old: Policies = { levels: policies.levels, classes: policies.classes, projects: policies.projects };
    expect(writes(old, "reviewer")).toBe(true);
    expect(permissionsIn(old, "developer", "a")).toMatchObject({ level: "high", always: ["Repository anlegen"], automations: [] });
  });
});

describe("what only the owner may do", () => {
  it("never reaches the API without the owner, and answers instead of throwing", async () => {
    const { ownerAction } = await import("../apps/office/src/adapters/viewer.ts");
    const work = vi.fn(async () => "erledigt");
    session.current = null;
    expect((await ownerAction("providers:write", work)).ok).toBe(false);
    session.current = { email: "admin@example.com", canManage: false };
    expect((await ownerAction("providers:write", work)).ok).toBe(false);
    expect(work).not.toHaveBeenCalled();

    session.current = { email: "owner@example.com", canManage: true };
    expect(await ownerAction("providers:write", work)).toEqual({ ok: true, message: "erledigt" });
    expect(work).toHaveBeenCalledWith({ actor: "owner@example.com", scopes: ["providers:write"] });
    expect(await ownerAction(null, async () => Promise.reject(new Error("Kaputt")))).toEqual({ ok: false, message: "Kaputt" });
  });
});

describe("connecting a machine from the office", () => {
  it("names the stage and this office, in a form the CLI accepts", () => {
    const origin = "https://office-dev.uguroezdamar.com";
    expect(connectSteps("dev", origin)[1]?.commands).toEqual([`pnpm ugur node up --stage dev --portal ${origin}`]);
    // One command for the first day and for every day after; a further plan is the only other one.
    expect(connectSteps("dev", origin).map((step) => step.title)).toEqual(["Agent holen", "Ein Befehl für alles", "Wiederkommen", "Weiteres Abo"]);
    expect(connectSteps("dev", origin)[2]?.commands).toEqual(["pnpm ugur node up --stage dev"]);
    expect(connectSteps("dev", origin)[3]?.commands).toEqual(["pnpm ugur node coder login --stage dev"]);
    expect(portalOrigin("dev", origin)).toBe(origin);
    expect(USER_CODE.test("BCDF-GHJ2")).toBe(true);
    expect(USER_CODE.test("<script>")).toBe(false);
  });

  it("says exactly what a machine lacks", () => {
    expect(missing(seat(), "dev")).toEqual([]);
    expect(missing(seat({ kind: "cloud", id: "cloud", capabilities: null }), "dev")).toEqual([]);
    // Offline says only that: what the machine told about Docker and its CLIs before is old.
    const away = missing(seat({ status: "offline", capabilities: { containers: false, coders: [] } }), "dev");
    expect(away.map((entry) => [entry.label, entry.command])).toEqual([["Nicht verbunden", commands.again("dev")]]);
    // Connected is not ready: each thing that is missing, with the command where one helps.
    const lacks = missing(seat({ capabilities: { containers: false, coders: [] } }), "dev");
    // Without Docker a machine reports no CLIs, so only Docker is known to be missing.
    expect(lacks.map((entry) => [entry.label, entry.command])).toEqual([["Docker läuft nicht", "pnpm ugur node up --stage dev"]]);
    const noCli = missing(seat({ capabilities: { containers: true, coders: [] } }), "dev");
    expect(noCli.map((entry) => [entry.label, entry.command])).toEqual([["Kein Coding-CLI angemeldet", "pnpm ugur node coder login --stage dev"]]);
    // The plans by name, and nothing while there is none.
    expect(codersText({ containers: true, coders: ["claude", "codex"] })).toBe("Claude Code, Codex");
    expect(codersText({ containers: true, coders: [] })).toBeNull();
    // With accounts each CLI says what stands behind it; the default name adds nothing and is left out.
    expect(codersText({ containers: true, coders: ["claude", "codex"], accounts: [{ coder: "claude", mode: "subscription", label: "Max privat" }, { coder: "codex", mode: "subscription", label: "Abo" }] })).toBe("Claude Code (Abo „Max privat“), Codex (Abo)");
    expect(codersText({ containers: true, coders: ["claude"], accounts: [{ coder: "claude", mode: "api", label: "Arbeit" }] })).toBe("Claude Code (API-Schlüssel „Arbeit“)");
    expect(MODEL_RULE).toContain("Sonnet");
    // What the API says about readiness counts before the seat's own facts.
    expect(missing(seat({ readiness: { state: "blocked", blockers: ["coder_paused"] } }), "dev").map((entry) => entry.command)).toEqual([null]);
  });

  it("tells connected from ready, and one computer from another", () => {
    expect(READY_LABEL[readinessOf(seat()).state]).toBe("arbeitsbereit");
    expect(readinessOf(seat({ capabilities: { containers: false, coders: ["claude"] } }))).toEqual({ state: "blocked", blockers: ["no_containers"] });
    expect(readinessOf(seat({ jobs: [{ status: "waiting_approval" }] })).state).toBe("waiting");
    expect(readinessOf(seat({ status: "offline" })).state).toBe("offline");
    // Memory as the system shows it: a "32 GB" machine reports 31,7.
    expect(memoryText(34_016_759_808)).toBe("31,7 GB");
    expect(deviceText({ hostname: "UGUR", platform: "win32", logicalCpus: 20, memoryBytes: 34_016_759_808 })).toBe("UGUR · Windows · 20 Kerne · 31,7 GB");
    expect(deviceText(null)).toBe("");
    expect(seenText(1_000, 1_000_000 + 130_000)).toBe("vor 2 Min.");
    expect(twinText({ seatId: "node:a", name: "Desktop", certain: true })).toContain("derselbe Computer wie „Desktop“");
    expect(twinText({ seatId: "node:a", name: "Desktop", certain: false })).toContain("vermutlich");
  });
});

describe("a cell of the database", () => {
  it("shows moments readable, counters as numbers and nothing protected", () => {
    expect(cellText("ciphertext", { protected: true })).toBe("geschützt");
    expect(cellText("output", null)).toBe("–");
    expect(cellText("tokens_in", 1_900_000_000)).toBe("1900000000");
    // Seconds and milliseconds are the same moment.
    expect(cellText("created_at", 1_796_000_000)).toBe(cellText("ts", 1_796_000_000_000));
    expect(cellText("created_at", 1_796_000_000)).toMatch(/26/);
  });
});
