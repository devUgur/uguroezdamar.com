import { describe, expect, it } from "vitest";
import { linksOf, NO_OUTSIDE, type OfficeOutside } from "../apps/office/src/features/agents/links.ts";
import type { Seat, ThreadProject } from "../apps/office/src/features/agents/types.ts";
import { layCampus, YARD_OF } from "../apps/office/src/features/agents/world/campus.ts";
import { buildFloorplan, type WorldAgent } from "../apps/office/src/features/agents/world/floorplan.ts";
import { distance } from "../apps/office/src/features/agents/world/geometry.ts";
import { insideHex } from "../apps/office/src/features/agents/world/hex.ts";

const agent = (id: string, role: string, x = 1, y = 1): WorldAgent => ({ id, role, desk: { x, y } });
const TEAM = [agent("chef", "ceo"), agent("product-owner", "product-analyst", 2), agent("developer", "coding-agent", 1, 2), agent("reviewer", "qa-reviewer", 3)];

const project = (id: string, name: string): ThreadProject => ({ id, name, repo: `owner/${id}`, visibility: "private" });

function seat(id: string, name: string, platform: string | null, kind: Seat["kind"] = "node"): Seat {
  return {
    id,
    kind,
    name,
    status: "online",
    readiness: { state: "ready", blockers: [] },
    occupant: { id: `developer@${id}`, role: "developer", name: `Developer · ${name}` },
    device: platform ? { hostname: name, platform, logicalCpus: 4, memoryBytes: 8 * 1024 ** 3 } : null,
    capabilities: { containers: true, coders: ["claude"] },
    projectId: null,
    lastSeenAt: null,
    jobs: [],
    recent: [],
  };
}

const OUTSIDE: OfficeOutside = {
  tools: [{ id: "neon", label: "Neon", url: "https://mcp.neon.tech/mcp", enabled: true, mode: "read", agents: [], tools: [1, 2], lastError: null }],
  devices: [{ id: "d1", name: "Claude Desktop", createdAt: 0, lastUsedAt: 1_000 }],
};

describe("connections of the company", () => {
  const links = linksOf({
    projects: [project("b", "Beta"), project("a", "Alpha")],
    loads: { a: { open: 3, running: 1 } },
    tones: { a: 2 },
    seats: [seat("node:vps", "VPS", "linux"), seat("node:pc", "Desktop", "win32"), seat("cloud", "Cloud", null, "cloud")],
    outside: OUTSIDE,
    now: 2_000,
  });

  it("turns projects, machines, tool servers and devices into things in the world", () => {
    expect(links.map(({ id, kind }) => `${kind}:${id}`)).toEqual([
      "repository:repository:a",
      "repository:repository:b",
      "cloud:seat:cloud",
      "computer:seat:node:pc",
      "server:seat:node:vps",
      "tool:tool:neon",
      "device:device:d1",
    ]);
  });

  it("says how each is doing and where it is managed", () => {
    const alpha = links.find((link) => link.id === "repository:a");
    expect(alpha).toMatchObject({ state: "working", tone: 2, href: "/settings/projects/a" });
    expect(links.find((link) => link.id === "seat:node:vps")).toMatchObject({ kind: "server", state: "ready", seatId: "node:vps" });
    expect(links.find((link) => link.id === "tool:neon")).toMatchObject({ detail: "mcp.neon.tech", state: "ready", href: "/settings/tools" });
    expect(links.find((link) => link.id === "device:d1")?.state).toBe("working");
  });

  it("marks a tool server with an error, and one switched off", () => {
    const [failing, off] = linksOf({ projects: [], loads: {}, tones: {}, seats: [], now: 0, outside: { ...NO_OUTSIDE, tools: [{ ...OUTSIDE.tools[0]!, id: "x", label: "A", lastError: "401" }, { ...OUTSIDE.tools[0]!, id: "y", label: "B", enabled: false }] } });
    expect(failing?.state).toBe("attention");
    expect(off?.state).toBe("offline");
  });
});

describe("the yards around the building", () => {
  const plan = buildFloorplan(TEAM);
  const many = Array.from({ length: 8 }, (_, index) => ({ id: `repository:${index}`, kind: "repository" as const }));
  const campus = layCampus(plan, [...many, { id: "seat:vps", kind: "server" }, { id: "tool:neon", kind: "tool" }, { id: "device:d1", kind: "device" }]);

  it("puts every connection outside, behind the room whose work it serves", () => {
    expect(campus.items).toHaveLength(11);
    for (const item of campus.items) {
      expect(plan.rooms.some((room) => insideHex(item, room.center) > 0), item.id).toBe(false);
      const home = plan.rooms.filter((room) => room.kind === YARD_OF[item.kind]).sort((a, b) => distance(b.center, { x: 0, z: 0 }) - distance(a.center, { x: 0, z: 0 }))[0];
      const nearest = plan.rooms.reduce((best, room) => (distance(room.center, item) < distance(best.center, item) ? room : best));
      expect(nearest.id, item.id).toBe(home?.id);
    }
  });

  it("keeps things apart and grows outward", () => {
    const repos = campus.items.filter((item) => item.kind === "repository");
    for (const [index, a] of repos.entries()) for (const b of repos.slice(index + 1)) expect(distance(a, b)).toBeGreaterThan(1.5);
    expect(distance(repos.at(-1)!, { x: 0, z: 0 })).toBeGreaterThan(distance(repos[0]!, { x: 0, z: 0 }));
  });

  it("widens the camera's reach to the yards", () => {
    expect(campus.bounds.maxX - campus.bounds.minX).toBeGreaterThan(plan.bounds.maxX - plan.bounds.minX);
    for (const item of campus.items) {
      expect(item.x).toBeGreaterThanOrEqual(campus.bounds.minX);
      expect(item.z).toBeLessThanOrEqual(campus.bounds.maxZ);
    }
  });
});
