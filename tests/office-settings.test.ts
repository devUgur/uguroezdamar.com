import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { commands, connectSteps, deviceText, missing, USER_CODE } from "../apps/office/src/features/machines/setup.ts";
import type { Seat } from "../apps/office/src/features/machines/types.ts";
import { cellText } from "../apps/office/src/features/data/format.ts";
import { isCurrent, SETTINGS } from "../apps/office/src/features/settings/sections.ts";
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
    const missingPages = SETTINGS.flatMap((group) => group.sections)
      .map((section) => `../apps/office/app/(office)${section.path}/page.tsx`)
      .filter((file) => !existsSync(resolve(import.meta.dirname, file)));
    expect(missingPages).toEqual([]);
  });

  it("marks a section on its own pages, and the overview only on itself", () => {
    expect(isCurrent({ path: "/settings/data" }, "/settings/data/tasks")).toBe(true);
    expect(isCurrent({ path: "/settings" }, "/settings/data")).toBe(false);
    expect(isCurrent({ path: "/settings/data" }, "/settings/database")).toBe(false);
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
    expect(connectSteps("dev", origin)[1]?.commands).toEqual([`pnpm ugur node join --stage dev --portal ${origin}`]);
    expect(portalOrigin("dev", origin)).toBe(origin);
    expect(USER_CODE.test("BCDF-GHJ2")).toBe(true);
    expect(USER_CODE.test("<script>")).toBe(false);
  });

  it("says exactly what a machine lacks", () => {
    expect(missing(seat(), "dev")).toEqual([]);
    expect(missing(seat({ kind: "cloud", id: "cloud", capabilities: null }), "dev")).toEqual([]);
    const lacks = missing(seat({ status: "offline", capabilities: { containers: false, coders: [] } }), "dev");
    expect(lacks).toHaveLength(3);
    expect(lacks[0]?.command).toBe(commands.start("dev"));
    expect(deviceText(seat())).toBe("Windows · 20 Kerne · 32 GB");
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
