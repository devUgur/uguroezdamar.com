import { DOOR_WIDTH, type Floorplan, type Wall } from "../../world/floorplan";
import { distance, lerp, type Pose2, type Vec2 } from "../../world/geometry";
import { CIRCUMRADIUS, GAP } from "../../world/hex";
import { box, sphere, type Part } from "../../world/parts";
import type { RoomKind } from "../../world/rooms";

const WALL_THICKNESS = 0.12;
const LOW = 0.36;
const SILL = 0.8;
const TALL = 2.4;

/** A hexagon with corners at ±z, as the rooms lie in the world. */
function platform(slot: Part["slot"], radius: number, height: number, top: number): Part {
  return { shape: "hexagon", slot, size: [radius, height, radius], at: [0, top - height / 2, 0], turn: [0, Math.PI / 6, 0] };
}

/** A room as a tile of its own: floor, a band in its color, a plinth. */
export function floorParts(): Part[] {
  return [platform("floor", CIRCUMRADIUS, 0.14, 0), platform("accent", CIRCUMRADIUS + 0.02, 0.09, -0.14), platform("trim", CIRCUMRADIUS - 0.12, 0.4, -0.23)];
}

export function doorwayParts(): Part[] {
  return [
    box("floor", [DOOR_WIDTH, 0.13, GAP + 0.3], [0, -0.068, 0], { bevel: 0.01 }),
    ...[-1, 1].map((side) => box("trim", [0.1, 0.5, GAP + 2 * WALL_THICKNESS], [side * (DOOR_WIDTH / 2 + 0.04), 0.25, 0], { bevel: 0.02 })),
  ];
}

/** Pieces of a wall of this length, along its own x axis; `reach` is how far it goes out of the room. */
function lowWall(length: number, center: number, reach = 0): Part[] {
  const depth = WALL_THICKNESS + reach;
  return [
    box("wall", [length, LOW, depth], [center, LOW / 2, -reach / 2], { bevel: 0.015 }),
    box("wood", [length, 0.035, depth + (reach ? 0.02 : 0.04)], [center, LOW + 0.015, -reach / 2], { bevel: 0.01 }),
  ];
}

/** A planter where the corners of rooms meet. */
function planterParts(): Part[] {
  return [
    { shape: "hexagon", slot: "trim", size: [0.36, 0.5, 0.36], at: [0, 0.25, 0] },
    { shape: "hexagon", slot: "wood", size: [0.38, 0.04, 0.38], at: [0, 0.5, 0] },
    ...Array.from({ length: 6 }, (_, index) => sphere("leaf", [0.13, 0.17, 0.13], [Math.sin(index * 1.05) * 0.17, 0.6, Math.cos(index * 1.05) * 0.17])),
    sphere("leaf", [0.17, 0.24, 0.17], [0, 0.68, 0]),
  ];
}

/** Where corners of two or more rooms come together. */
function junctions(plan: Floorplan): Vec2[] {
  const groups: { corners: Vec2[]; rooms: Set<string> }[] = [];
  for (const wall of plan.walls) {
    for (const corner of [wall.from, wall.to]) {
      const group = groups.find(({ corners }) => distance(corners[0] ?? corner, corner) < GAP * 1.5);
      if (!group) {
        groups.push({ corners: [corner], rooms: new Set([wall.roomId]) });
        continue;
      }
      group.rooms.add(wall.roomId);
      group.corners.push(corner);
    }
  }
  return groups
    .filter(({ rooms }) => rooms.size > 1)
    .map(({ corners }) => ({ x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length, z: corners.reduce((sum, { z }) => sum + z, 0) / corners.length }));
}

function windowWall(length: number): Part[] {
  const panes = 3;
  const pane = (length - 0.24) / panes;
  return [
    box("wall", [length, SILL, WALL_THICKNESS], [0, SILL / 2, 0], { bevel: 0.015 }),
    box("wood", [length, 0.04, WALL_THICKNESS + 0.1], [0, SILL + 0.02, 0.03], { bevel: 0.012 }),
    box("wall", [length, 0.2, WALL_THICKNESS], [0, TALL - 0.1, 0], { bevel: 0.015 }),
    box("accent", [length, 0.03, WALL_THICKNESS + 0.02], [0, TALL - 0.23, 0]),
    ...Array.from({ length: panes + 1 }, (_, index) => box("wall", [0.1, TALL - SILL - 0.2, WALL_THICKNESS], [(index - panes / 2) * pane, (TALL + SILL - 0.2) / 2, 0], { bevel: 0.01 })),
    box("glass", [length - 0.2, TALL - SILL - 0.2, 0.02], [0, (TALL + SILL - 0.2) / 2, 0]),
  ];
}

/** A plain tall wall, where something hangs. */
function solidWall(length: number): Part[] {
  return [box("wall", [length, TALL, WALL_THICKNESS], [0, TALL / 2, 0], { bevel: 0.015 }), box("accent", [length, 0.03, WALL_THICKNESS + 0.02], [0, TALL - 0.23, 0])];
}

/** Seen from here a wall stands behind its room and may be tall; everything else stays low, so the room is open to view. */
function behind(wall: Wall, view: { x: number; z: number }): boolean {
  return wall.normal.x * view.x + wall.normal.z * view.z < 0.05;
}

export interface PlacedParts {
  kind: RoomKind;
  pose: Pose2;
  parts: Part[];
}

/** Everything built, as opposed to furnished. `view` is the horizontal direction from the office to the camera. */
export function architecture(plan: Floorplan, view: { x: number; z: number }): PlacedParts[] {
  const boards = new Set(plan.fixtures.filter((fixture) => fixture.kind === "board").map((fixture) => fixture.roomId));
  const walls = plan.walls.map((wall): PlacedParts => {
    const length = distance(wall.from, wall.to) - 0.06;
    const middle = lerp(wall.from, wall.to, 0.5);
    const pose = { x: middle.x - wall.normal.x * 0.06, z: middle.z - wall.normal.z * 0.06, yaw: Math.atan2(-wall.normal.x, -wall.normal.z) };
    const side = (length - DOOR_WIDTH) / 2;
    const room = plan.rooms.find((candidate) => candidate.id === wall.roomId);
    // The board hangs on the back wall, the one the room's frame looks away from.
    const holdsBoard = room !== undefined && boards.has(room.id) && Math.cos(pose.yaw - room.pose.yaw) > 0.99;
    const parts = wall.door
      ? [-1, 1].flatMap((end) => lowWall(side, (end * (length - side)) / 2, GAP / 2))
      : behind(wall, view)
        ? holdsBoard ? solidWall(length) : windowWall(length)
        : lowWall(length, 0);
    return { kind: wall.kind, pose, parts };
  });
  return [
    ...plan.rooms.map((room) => ({ kind: room.kind, pose: { ...room.center, yaw: 0 }, parts: floorParts() })),
    ...plan.doorways.map((door) => ({ kind: "forum" as const, pose: door, parts: doorwayParts() })),
    ...junctions(plan).map((spot) => ({ kind: "forum" as const, pose: { ...spot, yaw: 0 }, parts: planterParts() })),
    ...walls,
  ];
}
