import type { FixtureKind, StationKind } from "./furniture/furniture";
import type { WallStyle } from "./furniture/walls";
import { place, type Pose2, type Vec2 } from "./geometry";
import { APOTHEM, CIRCUMRADIUS, DIRECTIONS, GAP, hexCenter, hexCorners, hexKey, neighbours, outwardYaw, type Hex } from "./hex";
import { ROOM_KINDS, ROOMS, roomOfRole, WALL_YAW, type PlacedPiece, type RoomFit, type RoomKind, type Wall as WallSide } from "./rooms";

export interface WorldAgent {
  id: string;
  role: string;
  /** Order of desks within a room, from the `agents` table (desk_y, then desk_x). */
  desk: { x: number; y: number };
}

export interface Room {
  id: string;
  kind: RoomKind;
  label: string;
  hex: Hex;
  center: Vec2;
  /** Frame of the room's blueprint in the world. */
  pose: Pose2;
}

export interface Station extends Pose2 {
  id: string;
  kind: StationKind;
  roomId: string;
  /** Stations of one piece of furniture: figures here are together. */
  group: string;
  approach: Vec2;
  seat?: number;
  /** The agent this desk belongs to; nobody else uses it. */
  ownerId?: string;
}

export interface Fixture extends Pose2 {
  id: string;
  kind: FixtureKind;
  roomId: string;
  y: number;
  /** The agent whose desk it stands on. */
  ownerId?: string;
  /** Racks and binders: their place in the order of the company's services or repositories, counted over all rooms. */
  slot?: number;
}

/** What the company is connected to, as far as the building has to make room for it. */
export interface Equipment {
  /** MCP tool servers and devices: one socket each. */
  services: number;
  /** Projects: one binder each. */
  repositories: number;
  /** Model providers with a key: one core each. */
  models: number;
}

export const NO_EQUIPMENT: Equipment = { services: 0, repositories: 0, models: 0 };

/** What the building counts per kind of holder. */
const HELD: Record<NonNullable<(typeof ROOMS)[RoomKind]["holds"]>, keyof Equipment> = { socket: "services", binder: "repositories", core: "models" };

/** No kind grows beyond this many rooms; what does not fit stays unshown. */
const MAX_ROOMS = 6;

export interface FurniturePlacement {
  roomId: string;
  kind: RoomKind;
  pose: Pose2;
  piece: PlacedPiece["piece"];
}

export interface Obstacle extends Pose2 {
  width: number;
  depth: number;
}

/** A wall to the outside. */
export interface Wall {
  roomId: string;
  kind: RoomKind;
  from: Vec2;
  to: Vec2;
  /** Direction out of the room. */
  normal: Vec2;
  style: WallStyle;
}

/** The wall two rooms share, with its door in the middle; `yaw` points from one into the other. */
export interface Doorway extends Pose2 {
  kinds: [RoomKind, RoomKind];
}

/** A pool of warm light on the floor. */
export interface GlowSpot extends Vec2 {
  radius: number;
}

export interface Floorplan {
  rooms: Room[];
  walls: Wall[];
  doorways: Doorway[];
  furniture: FurniturePlacement[];
  fixtures: Fixture[];
  glows: GlowSpot[];
  obstacles: Obstacle[];
  stations: Station[];
  /** The desk of every agent. */
  desks: Map<string, Station>;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export const DOOR_WIDTH = 1.5;

/** Which of its three outer walls a room has in this direction. */
function wallSide(room: Room, normal: Vec2): WallSide {
  const facing = (yaw: number) => -Math.sin(room.pose.yaw + yaw) * normal.x - Math.cos(room.pose.yaw + yaw) * normal.z;
  return (["back", "left", "right"] as const).reduce((best, side) => (facing(WALL_YAW[side]) > facing(WALL_YAW[best]) ? side : best));
}

/** Which agents sit in which room, in the order of their desks. Whoever finds no desk there sits on the dev floor. */
function assignRooms(agents: WorldAgent[]): Map<RoomKind, WorldAgent[]> {
  const byRoom = new Map<RoomKind, WorldAgent[]>(ROOM_KINDS.map((kind) => [kind, []]));
  const ordered = [...agents].sort((a, b) => a.desk.y - b.desk.y || a.desk.x - b.desk.x);
  for (const agent of ordered) {
    const own = byRoom.get(roomOfRole(agent.role));
    if (own && own.length < ROOMS[roomOfRole(agent.role)].capacity) own.push(agent);
    else byRoom.get("dev")?.push(agent);
  }
  return byRoom;
}

/** How the rooms of a kind are furnished when there are `count` of them, the first with `desks` desks. */
function fitsOf(count: number, desks: number): RoomFit[] {
  return Array.from({ length: count }, (_, index) => ({ desks: index ? 0 : desks, first: index === 0, through: index < count - 1 }));
}

/** How many racks or binders `count` rooms of a kind hold. */
function capacityOf(kind: RoomKind, count: number, desks: number): number {
  const { holds, furnish } = ROOMS[kind];
  return fitsOf(count, desks)
    .flatMap((fit) => furnish(fit))
    .flatMap(({ piece }) => piece.fixtures)
    .filter((fixture) => fixture.kind === holds).length;
}

/** How many rooms a kind needs: the dev floor for its desks, server room and archive for what they hold. */
function roomsOf(kind: RoomKind, occupants: Map<RoomKind, WorldAgent[]>, equipment: Equipment): number {
  const { holds, ring = true, capacity } = ROOMS[kind];
  const people = occupants.get(kind)?.length ?? 0;
  const least = ring ? 1 : 0;
  if (kind === "dev") return Math.max(least, Math.ceil(people / capacity));
  if (!holds) return least;
  const wanted = equipment[HELD[holds]];
  if (!wanted) return least;
  let count = Math.max(1, least);
  while (count < MAX_ROOMS && capacityOf(kind, count, Math.min(people, capacity)) < wanted) count += 1;
  return count;
}

/**
 * The ring around the forum, and behind it the rooms that grow: each kind outward along its own direction, one room
 * behind the other. Such a cell touches no other room, so no door opens where furniture stands; a room with another
 * behind it keeps the middle of its back wall free as the door (rooms.ts).
 */
function layRooms(occupants: Map<RoomKind, WorldAgent[]>, equipment: Equipment): Room[] {
  const rooms: Room[] = [];
  const add = (kind: RoomKind, hex: Hex, outward: Vec2) => {
    const center = hexCenter(hex);
    const number = rooms.filter((room) => room.kind === kind).length + 1;
    rooms.push({ id: `${kind}-${number}`, kind, label: number > 1 ? `${ROOMS[kind].label} ${number}` : ROOMS[kind].label, hex, center, pose: { ...center, yaw: outwardYaw(outward) } });
  };
  const counts = new Map(ROOM_KINDS.map((kind) => [kind, roomsOf(kind, occupants, equipment)]));
  // The ring first, so that its rooms keep their names and order whatever grows behind them.
  for (const kind of ROOM_KINDS) {
    const { direction, ring = true } = ROOMS[kind];
    if (!ring) continue;
    const hex = direction ? DIRECTIONS[direction] : { q: 0, r: 0 };
    add(kind, hex, direction ? hexCenter(hex) : { x: -1, z: 0 });
  }
  for (const kind of ROOM_KINDS) {
    const { direction, ring = true } = ROOMS[kind];
    if (!direction) continue;
    const step = DIRECTIONS[direction];
    for (let index = ring ? 1 : 0; index < (counts.get(kind) ?? 0); index += 1) {
      const distance = index + (ring ? 1 : 2);
      add(kind, { q: step.q * distance, r: step.r * distance }, hexCenter(step));
    }
  }
  return rooms;
}

function layWalls(rooms: Room[]): { walls: Wall[]; doorways: Doorway[] } {
  const byCell = new Map(rooms.map((room) => [hexKey(room.hex), room]));
  const walls: Wall[] = [];
  const doorways: Doorway[] = [];
  for (const room of rooms) {
    const corners = hexCorners(room.center);
    for (const cell of neighbours(room.hex)) {
      const other = hexCenter(cell);
      const length = Math.hypot(other.x - room.center.x, other.z - room.center.z);
      const normal = { x: (other.x - room.center.x) / length, z: (other.z - room.center.z) / length };
      const [from, to] = corners.filter((corner) => (corner.x - room.center.x) * normal.x + (corner.z - room.center.z) * normal.z > APOTHEM - 0.01);
      if (!from || !to) continue;
      const neighbour = byCell.get(hexKey(cell));
      if (!neighbour) {
        const style = ROOMS[room.kind].walls[wallSide(room, normal)];
        // The repositories hang once, in the first dev room; a room that grows outward has several walls on one side.
        const again = style === "projects" && walls.some((wall) => wall.style === "projects");
        walls.push({ roomId: room.id, kind: room.kind, from, to, normal, style: again ? "brick" : style });
      }
      // Every doorway once, from the room that comes first.
      if (neighbour && rooms.indexOf(neighbour) > rooms.indexOf(room)) {
        const reach = APOTHEM + GAP / 2;
        doorways.push({ x: room.center.x + normal.x * reach, z: room.center.z + normal.z * reach, yaw: Math.atan2(normal.x, normal.z), kinds: [room.kind, neighbour.kind] });
      }
    }
  }
  return { walls, doorways };
}

/**
 * The whole office from the list of agents: rooms in the honeycomb, their furniture in world coordinates, everything a
 * figure can use and everything it has to walk around. Pure data, the same in every browser.
 */
/** Whether the next cell outward along the room's direction holds a room: then the middle of its back wall is a door. */
function hasRoomBehind(rooms: Room[], room: Room): boolean {
  const direction = ROOMS[room.kind].direction;
  if (!direction) return false;
  // Every room lies on the axis of its direction, so the cell behind it is one more step along that axis.
  const step = DIRECTIONS[direction];
  const behind = hexKey({ q: room.hex.q + step.q, r: room.hex.r + step.r });
  return rooms.some((other) => hexKey(other.hex) === behind);
}

export function buildFloorplan(agents: WorldAgent[], equipment: Equipment = NO_EQUIPMENT): Floorplan {
  const occupants = assignRooms(agents);
  const rooms = layRooms(occupants, equipment);
  const { walls, doorways } = layWalls(rooms);
  const plan: Floorplan = { rooms, walls, doorways, furniture: [], fixtures: [], glows: [], obstacles: [], stations: [], desks: new Map(), bounds: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 } };

  const slots = new Map<string, number>();
  for (const room of rooms) {
    const { capacity, furnish } = ROOMS[room.kind];
    const own = occupants.get(room.kind)?.splice(0, capacity) ?? [];
    const waiting = [...own];
    const order = rooms.filter((other) => other.kind === room.kind).indexOf(room);
    furnish({ desks: own.length, first: order === 0, through: hasRoomBehind(rooms, room) }).forEach((placed, index) => {
      const pose = place(room.pose, { ...placed.at, yaw: placed.yaw ?? 0 });
      const group = `${room.id}/${index}`;
      const ownerId = placed.piece.stations.some((station) => station.kind === "desk") ? waiting.shift()?.id : undefined;
      plan.furniture.push({ roomId: room.id, kind: room.kind, pose, piece: placed.piece });
      plan.obstacles.push(...placed.piece.footprints.map((print) => ({ ...place(pose, { ...print.at, yaw: print.yaw ?? 0 }), width: print.width, depth: print.depth })));
      plan.fixtures.push(
        ...placed.piece.fixtures.map((fixture, part) => {
          const counted = fixture.kind === "socket" || fixture.kind === "binder" || fixture.kind === "core";
          const slot = counted ? (slots.get(fixture.kind) ?? 0) : undefined;
          if (slot !== undefined) slots.set(fixture.kind, slot + 1);
          return { id: `${group}/f${part}`, kind: fixture.kind, roomId: room.id, y: fixture.y, ownerId, slot, ...place(pose, { ...fixture.at, yaw: fixture.yaw ?? 0 }) };
        }),
      );
      plan.glows.push(...placed.piece.glows.map((glow) => ({ ...place(pose, glow.at), radius: glow.radius })));
      placed.piece.stations.forEach((spec, part) => {
        const approach = place(pose, spec.approach);
        const station: Station = { id: `${group}/${part}`, kind: spec.kind, roomId: room.id, group, seat: spec.seat, ownerId, approach: { x: approach.x, z: approach.z }, ...place(pose, { ...spec.at, yaw: spec.yaw }) };
        plan.stations.push(station);
        if (ownerId && spec.kind === "desk") plan.desks.set(ownerId, station);
      });
    });
  }

  for (const wall of walls) {
    if (wall.style !== "board" && wall.style !== "projects") continue;
    const inside = 0.056;
    plan.fixtures.push({
      id: `${wall.roomId}/${wall.style}`,
      kind: wall.style,
      roomId: wall.roomId,
      y: 1.62,
      x: (wall.from.x + wall.to.x) / 2 - wall.normal.x * inside,
      z: (wall.from.z + wall.to.z) / 2 - wall.normal.z * inside,
      yaw: Math.atan2(-wall.normal.x, -wall.normal.z),
    });
  }

  const xs = rooms.map((room) => room.center.x);
  const zs = rooms.map((room) => room.center.z);
  plan.bounds = { minX: Math.min(...xs) - APOTHEM, maxX: Math.max(...xs) + APOTHEM, minZ: Math.min(...zs) - CIRCUMRADIUS, maxZ: Math.max(...zs) + CIRCUMRADIUS };
  return plan;
}
