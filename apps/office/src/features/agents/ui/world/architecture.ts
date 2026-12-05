import { DOOR_WIDTH, type Floorplan, type Wall } from "../../world/floorplan";
import { outerWall, partition, post, WALL_HEIGHT } from "../../world/furniture/walls";
import { distance, lerp, type Pose2, type Vec2 } from "../../world/geometry";
import { CIRCUMRADIUS, GAP, insideHex } from "../../world/hex";
import { box, cylinder, sphere, type Part } from "../../world/parts";
import { hash } from "../../world/random";
import type { RoomKind } from "../../world/rooms";

export interface PlacedParts {
  kind: RoomKind;
  pose: Pose2;
  parts: Part[];
}

/** Outer walls that face the same way: they come and go together when the camera turns. */
export interface WallGroup {
  key: string;
  normal: Vec2;
  walls: PlacedParts[];
}

export interface Architecture {
  /** Always there. */
  fixed: PlacedParts[];
  /** The upper walls by direction. */
  groups: WallGroup[];
  /** The glass above the low walls between rooms, one by one. */
  partitions: PlacedParts[];
}

/** A hexagon with corners at ±z, as the rooms lie in the world. */
function platform(slot: Part["slot"], radius: number, height: number, top: number): Part {
  return { shape: "hexagon", slot, size: [radius, height, radius], at: [0, top - height / 2, 0], turn: [0, Math.PI / 6, 0] };
}

/** What a room stands on: a wooden rim and a stone base. The floor itself has a texture and is drawn by Floors. */
function baseParts(): Part[] {
  return [platform("woodDark", CIRCUMRADIUS + 0.2, 0.12, -0.012), platform("accent", CIRCUMRADIUS + 0.14, 0.06, -0.132), platform("brick", CIRCUMRADIUS + 0.06, 0.3, -0.192)];
}

function wallPose(wall: Wall): Pose2 {
  const middle = lerp(wall.from, wall.to, 0.5);
  return { x: middle.x, z: middle.z, yaw: Math.atan2(-wall.normal.x, -wall.normal.z) };
}

/** Corners of rooms, and whether an outer wall ends there. */
function corners(plan: Floorplan): { at: Vec2; outer: boolean }[] {
  const found: { points: Vec2[]; outer: boolean }[] = [];
  const add = (point: Vec2, outer: boolean) => {
    const known = found.find(({ points }) => distance(points[0] ?? point, point) < GAP * 2.5);
    if (!known) return void found.push({ points: [point], outer });
    known.points.push(point);
    known.outer ||= outer;
  };
  for (const wall of plan.walls) for (const end of [wall.from, wall.to]) add(end, true);
  for (const door of plan.doorways) {
    const along = { x: Math.cos(door.yaw), z: -Math.sin(door.yaw) };
    for (const side of [-1, 1]) add({ x: door.x + (along.x * side * CIRCUMRADIUS) / 2, z: door.z + (along.z * side * CIRCUMRADIUS) / 2 }, false);
  }
  return found.map(({ points, outer }) => ({ at: { x: points.reduce((sum, { x }) => sum + x, 0) / points.length, z: points.reduce((sum, { z }) => sum + z, 0) / points.length }, outer }));
}

/** A garden around the house: bushes and flowers where no room is. */
function garden(plan: Floorplan): PlacedParts[] {
  const { minX, maxX, minZ, maxZ } = plan.bounds;
  return Array.from({ length: 260 }, (_, index): PlacedParts | null => {
    const x = minX - 2.4 + hash(`gx${index}`) * (maxX - minX + 4.8);
    const z = minZ - 2.4 + hash(`gz${index}`) * (maxZ - minZ + 4.8);
    const gap = Math.max(...plan.rooms.map((room) => insideHex({ x, z }, room.center)));
    if (gap > -0.65 || gap < -2.6) return null;
    const kind = hash(`gk${index}`);
    const size = 0.7 + hash(`gs${index}`) * 0.7;
    const parts: Part[] =
      kind < 0.4
        ? [sphere("leaf", [0.34 * size, 0.26 * size, 0.32 * size], [0, -0.36, 0]), sphere("leafLight", [0.24 * size, 0.2 * size, 0.24 * size], [0.22 * size, -0.4, 0.1]), sphere("leaf", [0.2 * size, 0.17 * size, 0.2 * size], [-0.22 * size, -0.42, 0.08])]
        : kind < 0.8
          ? [0, 1, 2, 3].flatMap((stem) => {
              const at = { x: Math.sin(stem * 1.7 + index) * 0.2, z: Math.cos(stem * 1.7 + index) * 0.2 };
              return [cylinder("leaf", 0.012, 0.24, [at.x, -0.4, at.z]), sphere(stem % 2 ? "blossom" : "sunny", [0.06, 0.05, 0.06], [at.x, -0.27, at.z])];
            })
          : [sphere("plaster", [0.2 * size, 0.12 * size, 0.18 * size], [0, -0.48, 0]), sphere("trim", [0.12 * size, 0.08 * size, 0.12 * size], [0.2, -0.49, 0.08])];
    return { kind: "forum", pose: { x, z, yaw: hash(`gy${index}`) * 6 }, parts };
  }).filter((piece) => piece !== null);
}

/** Everything built, as opposed to furnished. */
export function architecture(plan: Floorplan): Architecture {
  const groups = new Map<string, WallGroup>();
  const partitions: PlacedParts[] = [];
  const fixed: PlacedParts[] = plan.rooms.map((room) => ({ kind: room.kind, pose: { ...room.center, yaw: 0 }, parts: baseParts() }));
  for (const wall of plan.walls) {
    const pose = wallPose(wall);
    const { low, high } = outerWall(wall.style, distance(wall.from, wall.to) + 0.06);
    fixed.push({ kind: wall.kind, pose, parts: low });
    const key = Math.round((Math.atan2(wall.normal.z, wall.normal.x) * 180) / Math.PI).toString();
    const group = groups.get(key) ?? { key, normal: wall.normal, walls: [] };
    group.walls.push({ kind: wall.kind, pose, parts: high });
    groups.set(key, group);
  }
  for (const door of plan.doorways) {
    const { low, high } = partition(CIRCUMRADIUS, DOOR_WIDTH);
    fixed.push({ kind: door.kinds[1], pose: door, parts: [...low, box("woodDark", [DOOR_WIDTH, 0.016, GAP + 0.06], [0, 0.008, 0])] });
    partitions.push({ kind: door.kinds[1], pose: door, parts: high });
  }
  for (const corner of corners(plan)) fixed.push({ kind: "forum", pose: { ...corner.at, yaw: 0 }, parts: post(0.68) });
  fixed.push(...garden(plan));
  return { fixed, groups: [...groups.values()], partitions };
}

/** Whether walls that face this way stand between the camera and their rooms. `view`: from the office to the camera. */
export function hidesRooms(normal: Vec2, view: Vec2): boolean {
  const length = Math.hypot(view.x, view.z) || 1;
  return (normal.x * view.x + normal.z * view.z) / length > 0.12;
}

/** From this close, glass between the camera and the place it looks at stands aside too. */
const CLOSE = 17;
const NEAR = 8;

/** Whether a partition at `at` is in the way of a close look at `target`. */
export function hidesPlace(at: Vec2, target: Vec2, camera: Vec2 & { y: number }): boolean {
  const view = { x: camera.x - target.x, z: camera.z - target.z };
  const flat = Math.hypot(view.x, view.z);
  if (flat < 0.01 || Math.hypot(flat, camera.y) > CLOSE) return false;
  const toward = ((at.x - target.x) * view.x + (at.z - target.z) * view.z) / flat;
  return toward > 0.6 && distance(at, target) < NEAR;
}

export { WALL_HEIGHT };
