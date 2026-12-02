import { describe, expect, it } from "vitest";
import { equipmentOf, linksOf, NO_OUTSIDE, type OfficeOutside } from "../apps/office/src/features/agents/links.ts";
import type { Seat, ThreadProject } from "../apps/office/src/features/agents/types.ts";
import { deskDeviceOf } from "../apps/office/src/features/agents/ui/office/seats.ts";
import { buildFloorplan, type Floorplan, type WorldAgent } from "../apps/office/src/features/agents/world/floorplan.ts";
import { insideHex } from "../apps/office/src/features/agents/world/hex.ts";

const agent = (id: string, role: string, x = 1, y = 1): WorldAgent => ({ id, role, desk: { x, y } });
const TEAM = [agent("chef", "ceo"), agent("product-owner", "product-analyst", 2), agent("developer", "coding-agent", 1, 2), agent("reviewer", "qa-reviewer", 3)];

const project = (id: string, name: string): ThreadProject => ({ id, name, repo: `owner/${id}`, visibility: "private" });

const OUTSIDE: OfficeOutside = {
  tools: [{ id: "neon", label: "Neon", url: "https://mcp.neon.tech/mcp", enabled: true, mode: "read", agents: [], tools: [1, 2], lastError: null }],
  devices: [{ id: "d1", name: "Claude Desktop", createdAt: 0, lastUsedAt: 1_000 }],
  providers: [
    { id: "workers-ai", label: "Workers AI", keySource: "builtin", models: 6, trainsOnData: false, calls: 10, costUsd: 0, balance: null, problem: null },
    { id: "anthropic", label: "Anthropic", keySource: "tenant", models: 4, trainsOnData: false, calls: 900, costUsd: 12.5, balance: null, problem: null },
    { id: "openai", label: "OpenAI", keySource: "tenant", models: 3, trainsOnData: false, calls: 0, costUsd: 0, balance: null, problem: "kein Guthaben mehr" },
  ],
};

/** Whether a point lies inside a piece of furniture. */
const blocked = (plan: Floorplan, point: { x: number; z: number }) =>
  plan.obstacles.some((box) => {
    const dx = point.x - box.x;
    const dz = point.z - box.z;
    const lx = dx * Math.cos(box.yaw) - dz * Math.sin(box.yaw);
    const lz = dx * Math.sin(box.yaw) + dz * Math.cos(box.yaw);
    return Math.abs(lx) < box.width / 2 && Math.abs(lz) < box.depth / 2;
  });

const slotsOf = (plan: Floorplan, kind: "socket" | "binder" | "core") =>
  plan.fixtures
    .filter((fixture) => fixture.kind === kind)
    .map((fixture) => fixture.slot)
    .sort((a, b) => (a ?? 0) - (b ?? 0));

describe("connections of the company", () => {
  const links = linksOf({ projects: [project("b", "Beta"), project("a", "Alpha")], loads: { a: { open: 3, running: 1 } }, tones: { a: 2 }, outside: OUTSIDE, now: 2_000 });

  it("splits repositories, services and model providers, machines are no connection", () => {
    expect(links.repositories.map((link) => link.id)).toEqual(["repository:a", "repository:b"]);
    expect(links.services.map((link) => `${link.kind}:${link.id}`)).toEqual(["tool:tool:neon", "device:device:d1"]);
    expect(links.models.map((link) => link.id)).toEqual(["model:anthropic", "model:workers-ai", "model:openai"]);
  });

  it("shows a provider as ready, one without balance as needing the owner, each in a fixed color", () => {
    expect(links.models.map((link) => link.state)).toEqual(["ready", "ready", "attention"]);
    expect(links.models[0]).toMatchObject({ kind: "model", href: "/settings/models" });
    expect(links.models[0]?.tone).toBe(linksOf({ projects: [], loads: {}, tones: {}, outside: OUTSIDE, now: 0 }).models[0]?.tone);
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
    expect(equipmentOf([project("a", "A")], OUTSIDE)).toEqual({ services: 2, repositories: 1, models: 3 });
  });
});

describe("equipment in the rooms", () => {
  it("opens the archive only when there are repositories", () => {
    expect(buildFloorplan(TEAM).rooms.some((room) => room.kind === "archive" || room.kind === "models")).toBe(false);
    const plan = buildFloorplan(TEAM, { services: 0, repositories: 3, models: 0 });
    expect(plan.rooms.filter((room) => room.kind === "archive")).toHaveLength(1);
    expect(slotsOf(plan, "binder").slice(0, 3)).toEqual([0, 1, 2]);
  });

  it("gives every service a socket in the patch panel and adds a server room when one is full", () => {
    for (const services of [0, 3, 8, 20]) {
      const plan = buildFloorplan(TEAM, { services, repositories: 0, models: 0 });
      const sockets = slotsOf(plan, "socket");
      expect(sockets.length, `${services}`).toBeGreaterThanOrEqual(services);
      expect(sockets).toEqual(sockets.map((_, index) => index));
      // The office's own racks stand in every server room, they hold no connection.
      expect(plan.fixtures.filter((fixture) => fixture.kind === "rack").every((fixture) => fixture.slot === undefined)).toBe(true);
    }
    expect(buildFloorplan(TEAM, { services: 20, repositories: 0, models: 0 }).rooms.filter((room) => room.kind === "server").length).toBeGreaterThan(1);
  });

  it("numbers binders across archive rooms and keeps every room on the floor", () => {
    const plan = buildFloorplan(TEAM, { services: 12, repositories: 60, models: 9 });
    for (const [kind, wanted] of [["binder", 60], ["core", 9]] as const) {
      const slots = slotsOf(plan, kind);
      expect(slots.length).toBeGreaterThanOrEqual(wanted);
      expect(slots).toEqual(slots.map((_, index) => index));
    }
    expect(plan.rooms.filter((room) => room.kind === "models").map((room) => room.label)).toEqual(["Modelle", "Modelle 2"]);
    for (const fixture of plan.fixtures.filter((entry) => entry.kind === "binder" || entry.kind === "socket" || entry.kind === "core")) {
      const room = plan.rooms.find((entry) => entry.id === fixture.roomId);
      expect(room && insideHex(fixture, room.center) > 0, fixture.id).toBe(true);
    }
    expect(new Set(plan.rooms.map((room) => `${room.hex.q},${room.hex.r}`)).size).toBe(plan.rooms.length);
  });

  it("keeps every door free, also where a room grows behind another", () => {
    for (const lead of [[], [agent("chef", "ceo")]]) {
      const plan = buildFloorplan([...TEAM.slice(1), ...lead], { services: 12, repositories: 30, models: 9 });
      for (const door of plan.doorways) {
        const normal = { x: Math.sin(door.yaw), z: Math.cos(door.yaw) };
        for (let across = -0.4; across <= 0.4; across += 0.2) {
          for (let through = -1; through <= 1; through += 0.1) {
            const point = { x: door.x + normal.x * through + normal.z * across, z: door.z + normal.z * through - normal.x * across };
            expect(blocked(plan, point), `${door.kinds.join("→")} at ${point.x.toFixed(2)},${point.z.toFixed(2)}`).toBe(false);
          }
        }
      }
    }
  });
});

describe("workplaces", () => {
  const device = (platform: string) => ({ hostname: "pc", platform, logicalCpus: 8, memoryBytes: 16 * 1024 ** 3 });
  const seat = (overrides: Partial<Seat>): Seat => ({
    id: "node:1",
    kind: "node",
    name: "Desktop",
    status: "online",
    occupant: { id: "developer@node:1", role: "coding-agent", name: "Developer · Desktop" },
    device: device("win32"),
    capabilities: { containers: true, coders: ["claude"] },
    projectId: "a",
    lastSeenAt: null,
    jobs: [{ taskId: "t", title: "README ergänzen", projectId: "a", threadId: "th", phase: null, startedAt: 0 }],
    recent: [],
    ...overrides,
  });

  it("tells which computer a desk is, what it works with and who sits there", () => {
    const { machines } = linksOf({ projects: [project("a", "Alpha")], loads: {}, tones: {}, outside: NO_OUTSIDE, seats: [seat({})], now: 0 });
    const desk = machines["developer@node:1"];
    expect(desk).toMatchObject({ id: "machine:node:1", kind: "machine", state: "working", detail: "Windows · Developer · Desktop", href: "/settings/machines" });
    expect(Object.fromEntries(desk?.facts.map(({ label, value }) => [label, value]) ?? [])).toMatchObject({
      Wer: "Developer · Desktop",
      Rechner: "pc · Windows · 8 Kerne · 16 GB",
      "Programmiert mit": "Claude Code",
      Docker: "läuft",
      Projekte: "Alpha",
      Gerade: "README ergänzen",
    });
  });

  it("marks a machine that cannot work, and one that is gone", () => {
    const { machines } = linksOf({ projects: [], loads: {}, tones: {}, outside: NO_OUTSIDE, now: 0, seats: [seat({ jobs: [], capabilities: { containers: false, coders: [] } }), seat({ id: "node:2", occupant: { id: "dev2", role: "coding-agent", name: "B" }, status: "offline", jobs: [] })] });
    expect(machines["developer@node:1"]?.state).toBe("attention");
    expect(machines.dev2?.state).toBe("offline");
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
