import type { FixtureKind, StationKind } from "./furniture/furniture";
import { place, type Pose2, type Vec2 } from "./geometry";
import { addHex, APOTHEM, CIRCUMRADIUS, DIRECTIONS, GAP, hexCenter, hexCorners, hexKey, neighbours, outwardYaw, type Hex } from "./hex";
import { ROOM_KINDS, ROOMS, roomOfRole, type PlacedPiece, type RoomKind } from "./rooms";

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
}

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

export interface Wall {
  roomId: string;
  kind: RoomKind;
  from: Vec2;
  to: Vec2;
  /** Direction out of the room. */
  normal: Vec2;
  door: boolean;
}

/** Floor between two rooms; `yaw` points from one into the other. */
export interface Doorway extends Pose2 {
  kinds: [RoomKind, RoomKind];
}

export interface Floorplan {
  rooms: Room[];
  walls: Wall[];
  doorways: Doorway[];
  furniture: FurniturePlacement[];
  fixtures: Fixture[];
  obstacles: Obstacle[];
  stations: Station[];
  /** The desk of every agent. */
  desks: Map<string, Station>;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export const DOOR_WIDTH = 1.5;

/** Which agents sit in which room, in the order of their desks. */
function assignRooms(agents: WorldAgent[]): Map<RoomKind, WorldAgent[]> {
  const byRoom = new Map<RoomKind, WorldAgent[]>(ROOM_KINDS.map((kind) => [kind, []]));
  const ordered = [...agents].sort((a, b) => a.desk.y - b.desk.y || a.desk.x - b.desk.x);
  for (const agent of ordered) byRoom.get(roomOfRole(agent.role))?.push(agent);
  return byRoom;
}

/** The free cell beside the rooms of a kind that lies furthest from the middle; its front door leads to its parent. */
function annexCell(rooms: Room[], kind: RoomKind): { hex: Hex; parent: Room } {
  const taken = new Set(rooms.map((room) => hexKey(room.hex)));
  const candidates = rooms
    .filter((room) => room.kind === kind)
    .flatMap((parent) => neighbours(parent.hex).map((hex) => ({ hex, parent })))
    .filter(({ hex }) => !taken.has(hexKey(hex)))
    .map((candidate) => ({ ...candidate, away: Math.hypot(hexCenter(candidate.hex).x, hexCenter(candidate.hex).z) }))
    .sort((a, b) => b.away - a.away || hexKey(a.hex).localeCompare(hexKey(b.hex)));
  const best = candidates[0];
  if (!best) throw new Error(`no free cell beside ${kind}`);
  return best;
}

function layRooms(occupants: Map<RoomKind, WorldAgent[]>): Room[] {
  const rooms: Room[] = [];
  const add = (kind: RoomKind, hex: Hex, outward: Vec2) => {
    const center = hexCenter(hex);
    const number = rooms.filter((room) => room.kind === kind).length + 1;
    rooms.push({ id: `${kind}-${number}`, kind, label: number > 1 ? `${ROOMS[kind].label} ${number}` : ROOMS[kind].label, hex, center, pose: { ...center, yaw: outwardYaw(outward) } });
  };
  for (const kind of ROOM_KINDS) {
    const { direction } = ROOMS[kind];
    const hex = direction ? addHex({ q: 0, r: 0 }, DIRECTIONS[direction]) : { q: 0, r: 0 };
    add(kind, hex, direction ? hexCenter(hex) : { x: -1, z: 0 });
  }
  for (const kind of ROOM_KINDS) {
    const { capacity } = ROOMS[kind];
    const needed = capacity ? Math.ceil((occupants.get(kind)?.length ?? 0) / capacity) : 1;
    for (let count = 1; count < needed; count += 1) {
      const { hex, parent } = annexCell(rooms, kind);
      const center = hexCenter(hex);
      add(kind, hex, { x: center.x - parent.center.x, z: center.z - parent.center.z });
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
      walls.push({ roomId: room.id, kind: room.kind, from, to, normal, door: Boolean(neighbour) });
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
export function buildFloorplan(agents: WorldAgent[]): Floorplan {
  const occupants = assignRooms(agents);
  const rooms = layRooms(occupants);
  const { walls, doorways } = layWalls(rooms);
  const plan: Floorplan = { rooms, walls, doorways, furniture: [], fixtures: [], obstacles: [], stations: [], desks: new Map(), bounds: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 } };

  for (const room of rooms) {
    const { capacity, furnish } = ROOMS[room.kind];
    const own = occupants.get(room.kind)?.splice(0, capacity) ?? [];
    const waiting = [...own];
    furnish(own.length).forEach((placed, index) => {
      const pose = place(room.pose, { ...placed.at, yaw: placed.yaw ?? 0 });
      const group = `${room.id}/${index}`;
      const ownerId = placed.piece.stations.some((station) => station.kind === "desk") ? waiting.shift()?.id : undefined;
      plan.furniture.push({ roomId: room.id, kind: room.kind, pose, piece: placed.piece });
      plan.obstacles.push(...placed.piece.footprints.map((print) => ({ ...place(pose, { ...print.at, yaw: print.yaw ?? 0 }), width: print.width, depth: print.depth })));
      plan.fixtures.push(...placed.piece.fixtures.map((fixture, part) => ({ id: `${group}/f${part}`, kind: fixture.kind, roomId: room.id, y: fixture.y, ownerId, ...place(pose, { ...fixture.at, yaw: fixture.yaw ?? 0 }) })));
      placed.piece.stations.forEach((spec, part) => {
        const approach = place(pose, spec.approach);
        const station: Station = { id: `${group}/${part}`, kind: spec.kind, roomId: room.id, group, seat: spec.seat, ownerId, approach: { x: approach.x, z: approach.z }, ...place(pose, { ...spec.at, yaw: spec.yaw }) };
        plan.stations.push(station);
        if (ownerId && spec.kind === "desk") plan.desks.set(ownerId, station);
      });
    });
  }

  const xs = rooms.map((room) => room.center.x);
  const zs = rooms.map((room) => room.center.z);
  plan.bounds = { minX: Math.min(...xs) - APOTHEM, maxX: Math.max(...xs) + APOTHEM, minZ: Math.min(...zs) - CIRCUMRADIUS, maxZ: Math.max(...zs) + CIRCUMRADIUS };
  return plan;
}
