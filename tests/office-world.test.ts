import { describe, expect, it } from "vitest";
import { ACTIVITY_BY_EVENT, activityOfEvent } from "../apps/api/src/office/activity.ts";
import { ACTIVITY_BY_EVENT as OFFICE_ACTIVITY_BY_EVENT, activityOf } from "../apps/office/src/features/agents/ui/office/agentState.ts";
import { WALK_SPEED } from "../apps/office/src/features/agents/world/actor.ts";
import { buildFloorplan, type Floorplan, type WorldAgent } from "../apps/office/src/features/agents/world/floorplan.ts";
import { CHAIR_SEAT } from "../apps/office/src/features/agents/world/furniture/furniture.ts";
import { distance, turnToward, type Vec2 } from "../apps/office/src/features/agents/world/geometry.ts";
import { hexKey, insideHex, PITCH } from "../apps/office/src/features/agents/world/hex.ts";
import { isOpenFloor, Navigation } from "../apps/office/src/features/agents/world/navigation.ts";
import { isPausePlace } from "../apps/office/src/features/agents/world/routine.ts";
import { OfficeSimulation, type Activity, type AgentState } from "../apps/office/src/features/agents/world/simulation.ts";

const agent = (id: string, role: string, x = 1, y = 1): WorldAgent => ({ id, role, desk: { x, y } });

/** The team as the migrations seed it. */
const TEAM = [
  agent("chef", "ceo"),
  agent("product-owner", "product-analyst", 2),
  agent("tech-lead", "tech-lead", 3),
  agent("reviewer", "qa-reviewer", 4),
  agent("developer", "coding-agent", 1, 2),
  agent("devops", "devops-release", 2, 2),
  agent("scrum-master", "scrum-master", 3, 2),
];

const T0 = 1_790_000_000_000;
const IDLE: Record<string, AgentState> = Object.fromEntries(TEAM.map(({ id }) => [id, { activity: "idle" }]));

/** An office somebody has just opened. */
function open(states: Record<string, AgentState>, now: number): OfficeSimulation {
  const simulation = new OfficeSimulation(TEAM, states, now);
  simulation.advance(now);
  return simulation;
}

/** Runs the office and calls back after every frame of the given length. */
function run(simulation: OfficeSimulation, from: number, seconds: number, frame: () => void = () => undefined, frameMs = 1000 / 60): number {
  let now = from;
  while (now < from + seconds * 1000) {
    now += frameMs;
    simulation.advance(now);
    frame();
  }
  return now;
}

/** A straight way cuts the corner of a doorway by less than a grid cell. */
function insideDoorway(plan: Floorplan, point: Vec2): boolean {
  return plan.doorways.some((door) => distance(door, point) < 1.1);
}

const position = (simulation: OfficeSimulation, id: string): Vec2 => simulation.view(id)!.position;

describe("activity from events", () => {
  it("is the same in the API and the office", () => {
    expect(OFFICE_ACTIVITY_BY_EVENT).toEqual(ACTIVITY_BY_EVENT);
    for (const phase of ["started", "committed", "discarded", "other", undefined]) {
      expect(activityOf("local_implementation", phase)).toBe(activityOfEvent("local_implementation", phase));
    }
  });

  it("does not change for events about the work: a handoff or a check sends nobody away from the desk", () => {
    for (const type of ["agent_handoff", "task_updated", "task_created", "code_verified", "sandbox_run", "policy_allowed", "workflow_updated", null]) {
      expect(activityOfEvent(type)).toBeNull();
    }
    expect(activityOfEvent("local_implementation", "started")).toBe("working");
  });
});

describe("floor plan", () => {
  const plan = buildFloorplan(TEAM);

  it("lays one room per kind on neighbouring cells of the honeycomb", () => {
    expect(plan.rooms).toHaveLength(7);
    expect(new Set(plan.rooms.map((room) => hexKey(room.hex))).size).toBe(7);
    const forum = plan.rooms.find((room) => room.kind === "forum")!;
    for (const room of plan.rooms) if (room !== forum) expect(distance(room.center, forum.center)).toBeCloseTo(PITCH);
    expect(plan.doorways).toHaveLength(12);
  });

  it("gives every agent a desk of its own, inside the room of its role", () => {
    expect(plan.desks.size).toBe(TEAM.length);
    expect(new Set([...plan.desks.values()].map((desk) => desk.id)).size).toBe(TEAM.length);
    for (const desk of plan.desks.values()) {
      const room = plan.rooms.find((candidate) => candidate.id === desk.roomId)!;
      expect(insideHex(desk, room.center)).toBeGreaterThan(0.2);
    }
    expect(plan.desks.get("chef")?.roomId).toBe("command-1");
    expect(plan.desks.get("reviewer")?.roomId).toBe("qa-1");
  });

  it("keeps furniture inside its room and free of other furniture", () => {
    const corners = (box: Floorplan["obstacles"][number]) =>
      [-1, 1].flatMap((x) =>
        [-1, 1].map((z) => {
          const local = { x: (x * box.width) / 2, z: (z * box.depth) / 2 };
          return { x: box.x + local.x * Math.cos(box.yaw) + local.z * Math.sin(box.yaw), z: box.z - local.x * Math.sin(box.yaw) + local.z * Math.cos(box.yaw) };
        }),
      );
    for (const box of plan.obstacles) {
      const inside = plan.rooms.some((room) => corners(box).every((corner) => insideHex(corner, room.center) > -0.02));
      expect(inside, `obstacle at ${box.x.toFixed(2)},${box.z.toFixed(2)} (${box.width}×${box.depth})`).toBe(true);
    }
    for (const [index, a] of plan.furniture.entries()) {
      for (const b of plan.furniture.slice(index + 1)) {
        if (a.piece.footprints.length && b.piece.footprints.length) expect(distance(a.pose, b.pose)).toBeGreaterThan(0.5);
      }
    }
  });

  it("adds rooms behind the dev floor when its desks run out, and everybody still gets to every desk", () => {
    const many = [...Array.from({ length: 8 }, (_, index) => agent(`dev-${index}`, "coding-agent", index + 1)), agent("chef-2", "ceo"), agent("odd", "unknown-role")];
    const grown = buildFloorplan([...TEAM, ...many]);
    const floors = grown.rooms.filter((room) => room.kind === "dev");
    expect(floors).toHaveLength(3);
    for (const [index, floor] of floors.slice(1).entries()) expect(distance(floors[index]!.center, floor.center)).toBeCloseTo(PITCH);
    expect(grown.desks.size).toBe(TEAM.length + many.length);
    expect(grown.desks.get("chef-2")?.roomId).toMatch(/^dev-/);
    const navigation = new Navigation(grown);
    const forum = grown.stations.find((station) => station.kind === "meeting")!;
    for (const [id, desk] of grown.desks) {
      const path = navigation.path(forum.approach, desk.approach);
      const clear = path.slice(0, -1).every((point) => isOpenFloor(grown, point) || distance(point, path[0]!) < 0.3 || distance(point, path.at(-1)!) < 0.3 || insideDoorway(grown, point));
      expect(path.length > 2 && clear, id).toBe(true);
    }
  });

  it("has a place to rest for everybody", () => {
    expect(plan.stations.filter(isPausePlace).length).toBeGreaterThanOrEqual(TEAM.length + 4);
  });
});

describe("ways", () => {
  const plan = buildFloorplan(TEAM);
  const navigation = new Navigation(plan);

  it("leads from every station to every other without crossing furniture or walls", () => {
    for (const from of plan.stations) {
      for (const to of plan.stations.filter((station) => station.kind !== from.kind || station.roomId !== from.roomId)) {
        const path = navigation.path(from.approach, to.approach);
        expect(path.length, `${from.id} → ${to.id}`).toBeGreaterThan(2);
        for (let index = 1; index < path.length; index += 1) {
          const [a, b] = [path[index - 1]!, path[index]!];
          const samples = Math.ceil(distance(a, b) / 0.1);
          for (let step = 0; step <= samples; step += 1) {
            const point = { x: a.x + ((b.x - a.x) * step) / samples, z: a.z + ((b.z - a.z) * step) / samples };
            const blocked = plan.obstacles.some((box) => {
              const dx = point.x - box.x;
              const dz = point.z - box.z;
              const lx = dx * Math.cos(box.yaw) - dz * Math.sin(box.yaw);
              const lz = dx * Math.sin(box.yaw) + dz * Math.cos(box.yaw);
              return Math.abs(lx) < box.width / 2 && Math.abs(lz) < box.depth / 2;
            });
            expect(blocked, `${from.id} → ${to.id} at ${point.x.toFixed(2)},${point.z.toFixed(2)}`).toBe(false);
          }
        }
      }
    }
  });

  it("lays the same floor on its grid as the plan says", () => {
    const { minX, maxX, minZ, maxZ } = plan.bounds;
    const grid = navigation as unknown as { open: Uint8Array; point: (cell: number) => Vec2 };
    expect(maxX - minX).toBeGreaterThan(20);
    expect(maxZ - minZ).toBeGreaterThan(20);
    grid.open.forEach((open, cell) => expect(open === 1, `cell ${cell}`).toBe(isOpenFloor(plan, grid.point(cell))));
  });

  it("steps onto every station from open floor", () => {
    for (const station of plan.stations) expect(isOpenFloor(plan, station.approach), station.id).toBe(true);
  });
});

describe("office in motion", () => {
  it("walks at one speed, always, at any frame rate and without jumps", () => {
    for (const frameMs of [1000 / 144, 1000 / 60, 1000 / 24]) {
      const simulation = open(IDLE, T0);
      const before = new Map(TEAM.map(({ id }) => [id, { ...position(simulation, id), odometer: simulation.view(id)!.odometer }]));
      let now = T0;
      let walked = 0;
      for (const [index, activity] of (["idle", "working", "idle", "waiting", "idle"] as Activity[]).entries()) {
        simulation.setActivity(TEAM[index]!.id, activity);
        simulation.setActivity("developer", activity);
        now = run(simulation, now, 12, () => {
          for (const { id } of TEAM) {
            const view = simulation.view(id)!;
            const last = before.get(id)!;
            const moved = distance(last, view.position);
            // One frame's way at walking speed, plus one fixed step and the sideways step for somebody met.
            expect(moved).toBeLessThanOrEqual((WALK_SPEED + 0.6) * ((frameMs + 1000 / 60) / 1000) + 0.02);
            walked += view.odometer - last.odometer;
            before.set(id, { ...view.position, odometer: view.odometer });
          }
        }, frameMs);
      }
      expect(walked).toBeGreaterThan(10);
    }
  });

  it("covers exactly speed × time on a way", () => {
    const simulation = open(IDLE, T0);
    const at = run(simulation, T0, 50);
    const before = new Map(["chef", "developer"].map((id) => [id, simulation.view(id)!.odometer]));
    simulation.setActivity("chef", "working");
    simulation.setActivity("developer", "working");
    run(simulation, at, 2);
    for (const [id, odometer] of before) expect(simulation.view(id)!.odometer - odometer).toBeCloseTo(WALK_SPEED * 2, 1);
  });

  it("brings a working agent to its own desk and keeps it there", () => {
    const simulation = open(IDLE, T0);
    let now = run(simulation, T0, 20);
    for (const { id } of TEAM) simulation.setActivity(id, "working");
    now = run(simulation, now, 40);
    for (const { id } of TEAM) {
      expect(simulation.isAtDesk(id), id).toBe(true);
      expect(simulation.view(id)).toMatchObject({ posture: "type", seat: CHAIR_SEAT });
    }
    run(simulation, now, 60, () => {
      for (const { id } of TEAM) expect(simulation.isAtDesk(id)).toBe(true);
    }, 100);
    expect(simulation.load).toBe(TEAM.length);
  });

  it("never lets an agent without work stand around at a desk or at the forum table", () => {
    const simulation = open(IDLE, T0);
    const seen = new Set<string>();
    run(simulation, T0, 600, () => {
      for (const { id } of TEAM) {
        const { posture } = simulation.view(id)!;
        seen.add(posture);
        expect(simulation.isAtDesk(id)).toBe(false);
        expect(["type", "raise", "slump"]).not.toContain(posture);
      }
      const places = TEAM.map(({ id }) => simulation.view(id)!).filter(({ posture }) => posture !== "walk").map(({ position: { x, z } }) => `${x.toFixed(2)},${z.toFixed(2)}`);
      expect(new Set(places).size).toBe(places.length);
    }, 100);
    for (const posture of ["walk", "brew", "lounge", "drink", "talk", "listen", "play", "read"]) expect(seen).toContain(posture);
  });

  it("fetches a coffee after work and carries it to a seat or a table", () => {
    let carried = 0;
    for (let pause = 0; pause < 12; pause += 1) {
      const start = T0 + pause * 61_000;
      const simulation = open({ ...IDLE, developer: { activity: "working" } }, start);
      expect(simulation.isAtDesk("developer")).toBe(true);
      simulation.setActivity("developer", "idle");
      const captions: string[] = [];
      let cup = false;
      run(simulation, start, 45, () => {
        cup ||= simulation.view("developer")!.carriesCup;
        const caption = simulation.getCaptions().developer!;
        if (captions.at(-1) !== caption) captions.push(caption);
      });
      expect(captions.slice(0, 2)).toEqual(["toPause", "coffee"]);
      carried += cup ? 1 : 0;
    }
    expect(carried).toBeGreaterThan(4);
  });

  it("shows the same picture after every reload and in every browser", () => {
    const states: Record<string, AgentState> = { ...IDLE, "tech-lead": { activity: "working", since: T0 - 20_000 }, chef: { activity: "idle", since: T0 + 30_000 } };
    const first = new OfficeSimulation(TEAM, { ...states, chef: { activity: "working" } }, T0);
    // One browser was open all along and saw the chef finish; frames of any length.
    let now = T0;
    first.advance(now);
    for (let frame = 0; frame < 4_000; frame += 1) {
      now += 9 + ((frame * 37) % 29);
      if (now >= T0 + 30_000) first.setActivity("chef", "idle", T0 + 30_000);
      first.advance(now);
      if (frame % 250) continue;
      // Another one opens now.
      const second = open(now >= T0 + 30_000 ? states : { ...states, chef: { activity: "working" } }, now);
      for (const { id } of TEAM) {
        const [a, b] = [first.view(id)!, second.view(id)!];
        expect(distance(a.position, b.position), `${id} at ${now - T0}`).toBeLessThan(0.12);
        expect(b.posture, `${id} at ${now - T0}`).toBe(a.posture);
        expect(b.carriesCup).toBe(a.carriesCup);
      }
      expect(second.getCaptions()).toEqual(first.getCaptions());
    }
  });

  it("moves nobody else when somebody starts to work", () => {
    const [quiet, busy] = [open(IDLE, T0), open(IDLE, T0)];
    busy.setActivity("devops", "working");
    run(quiet, T0, 130);
    run(busy, T0, 130);
    for (const { id } of TEAM) if (id !== "devops") expect(distance(position(quiet, id), position(busy, id)), id).toBeLessThan(0.25);
  });

  it("opens quickly although it replays what happened before", () => {
    const started = performance.now();
    open(IDLE, T0 + 59_000);
    expect(performance.now() - started).toBeLessThan(1_500);
  });

  it("lets two agents meet for a handoff, then sends the receiver to its desk", () => {
    const simulation = open({ ...IDLE, developer: { activity: "working" } }, T0);
    simulation.setActivity("developer", "idle");
    simulation.setActivity("reviewer", "working");
    simulation.handOff("developer", "reviewer");
    let met = false;
    let together = 0;
    run(simulation, T0, 60, () => {
      if (!simulation.handingOver) return;
      met = true;
      together = Math.max(together, distance(position(simulation, "developer"), position(simulation, "reviewer")));
      expect(new Set([simulation.view("developer")!.posture, simulation.view("reviewer")!.posture])).toEqual(new Set(["talk", "listen"]));
    });
    expect(met).toBe(true);
    expect(together).toBeLessThan(1.6);
    expect(simulation.isAtDesk("reviewer")).toBe(true);
  });

  it("does not call a working agent away for a handoff", () => {
    const simulation = open({ ...IDLE, developer: { activity: "working" }, reviewer: { activity: "working" } }, T0);
    simulation.handOff("developer", "reviewer");
    run(simulation, T0, 5, () => expect(simulation.isAtDesk("developer")).toBe(true));
  });

  it("shows waiting and failed agents at their desk", () => {
    const simulation = open({ ...IDLE, chef: { activity: "waiting" }, devops: { activity: "error" } }, T0);
    expect(simulation.view("chef")?.posture).toBe("raise");
    expect(simulation.view("devops")?.posture).toBe("slump");
    expect(simulation.getCaptions()).toMatchObject({ chef: "waiting", devops: "error" });
  });

  it("is right after a gap nobody watched, and without motion at once", () => {
    const simulation = open(IDLE, T0);
    simulation.setActivity("chef", "working");
    simulation.advance(T0 + 3_600_000);
    expect(simulation.isAtDesk("chef")).toBe(true);
    simulation.setActivity("chef", "idle");
    simulation.settle(T0 + 3_600_100);
    expect(simulation.isAtDesk("chef")).toBe(false);
    expect(simulation.view("chef")?.posture).not.toBe("walk");
  });

  it("turns along the shorter way and never past the target", () => {
    expect(turnToward(3, -3, 0.1)).toBeGreaterThan(3); // across ±π, not through 0
    expect(turnToward(0, 0.05, 0.1)).toBeCloseTo(0.05);
  });
});
