import { describe, expect, it } from "vitest";
import { equipmentOf, linksOf, NO_OUTSIDE, type OfficeOutside } from "../apps/office/src/features/agents/links.ts";
import type { ThreadProject } from "../apps/office/src/features/agents/types.ts";
import { deskDeviceOf } from "../apps/office/src/features/agents/ui/office/seats.ts";
import { buildFloorplan, type Floorplan, type WorldAgent } from "../apps/office/src/features/agents/world/floorplan.ts";
import { insideHex } from "../apps/office/src/features/agents/world/hex.ts";

const agent = (id: string, role: string, x = 1, y = 1): WorldAgent => ({ id, role, desk: { x, y } });
const TEAM = [agent("chef", "ceo"), agent("product-owner", "product-analyst", 2), agent("developer", "coding-agent", 1, 2), agent("reviewer", "qa-reviewer", 3)];

const project = (id: string, name: string): ThreadProject => ({ id, name, repo: `owner/${id}`, visibility: "private" });

const OUTSIDE: OfficeOutside = {
  tools: [{ id: "neon", label: "Neon", url: "https://mcp.neon.tech/mcp", enabled: true, mode: "read", agents: [], tools: [1, 2], lastError: null }],
  devices: [{ id: "d1", name: "Claude Desktop", createdAt: 0, lastUsedAt: 1_000 }],
};

const slotsOf = (plan: Floorplan, kind: "rack" | "binder") =>
  plan.fixtures
    .filter((fixture) => fixture.kind === kind)
    .map((fixture) => fixture.slot)
    .sort((a, b) => (a ?? 0) - (b ?? 0));

describe("connections of the company", () => {
  const links = linksOf({ projects: [project("b", "Beta"), project("a", "Alpha")], loads: { a: { open: 3, running: 1 } }, tones: { a: 2 }, outside: OUTSIDE, now: 2_000 });

  it("splits repositories from services, machines are no connection", () => {
    expect(links.repositories.map((link) => link.id)).toEqual(["repository:a", "repository:b"]);
    expect(links.services.map((link) => `${link.kind}:${link.id}`)).toEqual(["tool:tool:neon", "device:device:d1"]);
  });

  it("says how each is doing and where it is managed", () => {
    expect(links.repositories[0]).toMatchObject({ state: "working", tone: 2, href: "/settings/projects/a" });
    expect(links.services[0]).toMatchObject({ detail: "mcp.neon.tech", state: "ready", href: "/settings/tools" });
    expect(links.services[1]?.state).toBe("working");
  });

  it("marks a tool server with an error, and one switched off", () => {
    const tool = OUTSIDE.tools[0]!;
    const { services } = linksOf({ projects: [], loads: {}, tones: {}, now: 0, outside: { ...NO_OUTSIDE, tools: [{ ...tool, id: "x", label: "A", lastError: "401" }, { ...tool, id: "y", label: "B", enabled: false }] } });
    expect(services.map((link) => link.state)).toEqual(["attention", "offline"]);
  });

  it("counts what the rooms have to hold", () => {
    expect(equipmentOf([project("a", "A")], OUTSIDE)).toEqual({ services: 2, repositories: 1 });
  });
});

describe("equipment in the rooms", () => {
  it("opens the archive only when there are repositories", () => {
    expect(buildFloorplan(TEAM).rooms.some((room) => room.kind === "archive")).toBe(false);
    const plan = buildFloorplan(TEAM, { services: 0, repositories: 3 });
    expect(plan.rooms.filter((room) => room.kind === "archive")).toHaveLength(1);
    expect(slotsOf(plan, "binder").slice(0, 3)).toEqual([0, 1, 2]);
  });

  it("gives every service a rack and adds a server room when one is full", () => {
    for (const services of [0, 3, 8, 20]) {
      const plan = buildFloorplan(TEAM, { services, repositories: 0 });
      const racks = slotsOf(plan, "rack");
      expect(racks.length, `${services}`).toBeGreaterThanOrEqual(services);
      expect(racks).toEqual(racks.map((_, index) => index));
    }
    expect(buildFloorplan(TEAM, { services: 20, repositories: 0 }).rooms.filter((room) => room.kind === "server").length).toBeGreaterThan(1);
  });

  it("numbers binders across archive rooms and keeps every room on the floor", () => {
    const plan = buildFloorplan(TEAM, { services: 12, repositories: 60 });
    const binders = slotsOf(plan, "binder");
    expect(binders.length).toBeGreaterThanOrEqual(60);
    expect(binders).toEqual(binders.map((_, index) => index));
    for (const fixture of plan.fixtures.filter((entry) => entry.kind === "binder" || entry.kind === "rack")) {
      const room = plan.rooms.find((entry) => entry.id === fixture.roomId);
      expect(room && insideHex(fixture, room.center) > 0, fixture.id).toBe(true);
    }
    expect(new Set(plan.rooms.map((room) => `${room.hex.q},${room.hex.r}`)).size).toBe(plan.rooms.length);
  });
});

describe("desk devices", () => {
  it("shows the machine a seat runs on", () => {
    const device = (platform: string) => ({ hostname: "h", platform, logicalCpus: 4, memoryBytes: 1 });
    expect(deskDeviceOf({ kind: "node", device: device("linux") })).toBe("server");
    expect(deskDeviceOf({ kind: "node", device: device("win32") })).toBe("desktop");
    expect(deskDeviceOf({ kind: "node", device: device("darwin") })).toBe("laptop");
    expect(deskDeviceOf({ kind: "cloud", device: null })).toBe("cloud");
  });
});
