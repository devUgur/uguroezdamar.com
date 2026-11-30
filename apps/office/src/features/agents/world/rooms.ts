import { armchair, barTable, bookshelf, coffeeBar, coffeeTable, kicker, plant, rug, sofa } from "./furniture/rest";
import { controlConsole, desk, deviceCabinet, forumTable, serverRack, testBench, wallBoard } from "./furniture/work";
import type { Furniture } from "./furniture/furniture";
import { rotate, type Vec2 } from "./geometry";
import { APOTHEM, type Direction } from "./hex";

export type RoomKind = "forum" | "command" | "planning" | "dev" | "qa" | "server" | "lounge";

export interface PlacedPiece {
  piece: Furniture;
  at: Vec2;
  yaw?: number;
}

/**
 * A room is described once, in its own frame: the back wall at -z, doors towards the forum (+z) and the two
 * neighbours in the ring. The floor plan turns it to its place in the honeycomb.
 */
export interface RoomBlueprint {
  label: string;
  /** Where the room lies around the forum; absent for the forum itself. */
  direction?: Direction;
  /** Desks in this room; agents beyond that sit on the dev floor, which grows by rooms. */
  capacity: number;
  furnish: (desks: number) => PlacedPiece[];
}

type Wall = "back" | "left" | "right";

const WALL_YAW: Record<Wall, number> = { back: 0, left: Math.PI / 3, right: -Math.PI / 3 };
const DESK_DEPTH = 0.58;

/** Puts a piece with its back to one of the three outer walls. `depth`: from the wall to the middle of the piece. */
function against(wall: Wall, piece: Furniture, depth: number, along = 0): PlacedPiece {
  const yaw = WALL_YAW[wall];
  return { piece, at: rotate({ x: along, z: depth - APOTHEM }, yaw), yaw };
}

/** The two corners beside the doors, where nobody walks. */
function cornerPlants(left = 1, right = 0.8): PlacedPiece[] {
  return [
    { piece: plant(left), at: { x: 0.45 - APOTHEM, z: -0.05 } },
    { piece: plant(right), at: { x: APOTHEM - 0.45, z: -0.05 } },
  ];
}

/** Desks in the order they are handed out; the floor plan takes the desk stations in the same order. */
function desksAt(walls: [Wall, number][], count: number): PlacedPiece[] {
  return walls.slice(0, count).map(([wall, along]) => against(wall, desk(), DESK_DEPTH, along));
}

export const ROOMS: Record<RoomKind, RoomBlueprint> = {
  forum: {
    label: "Forum",
    capacity: 0,
    furnish: () => [
      { piece: rug(1.9), at: { x: 0, z: 0 } },
      { piece: forumTable(), at: { x: 0, z: 0 } },
      { piece: barTable(3, -Math.PI / 2), at: { x: 3, z: 0 } },
      { piece: barTable(3, Math.PI / 2), at: { x: -3, z: 0 } },
      ...[1, 2, 4, 5].map((corner) => ({ piece: plant(corner % 2 ? 1 : 0.8), at: { x: Math.cos((corner * Math.PI) / 3) * 3.7, z: Math.sin((corner * Math.PI) / 3) * 3.7 } })),
    ],
  },
  command: {
    label: "Leitung",
    direction: "west",
    capacity: 1,
    // The only desk that faces the room: whoever leads sees everybody come in.
    furnish: (desks) => [
      { piece: rug(1.8), at: { x: 0, z: -1.7 } },
      ...(desks ? [{ piece: desk(1.9), at: { x: 0, z: -2.05 }, yaw: Math.PI }] : []),
      against("left", bookshelf(), 0.32),
      against("right", bookshelf(), 0.32),
      ...cornerPlants(1.15, 1),
    ],
  },
  planning: {
    label: "Planung",
    direction: "northWest",
    capacity: 2,
    furnish: (desks) => [{ piece: rug(1.6), at: { x: 0, z: -1 } }, against("back", wallBoard(), 0.2), ...desksAt([["right", 0], ["left", 0]], desks), ...cornerPlants()],
  },
  dev: {
    label: "Entwicklung",
    direction: "northEast",
    capacity: 4,
    // A full room leaves its back wall free: there the next one begins.
    furnish: (desks) => [
      { piece: rug(1.5), at: { x: 0, z: -0.6 } },
      ...(desks < 3
        ? [...desksAt([["back", -0.9], ["back", 0.9]], desks), against("left", bookshelf(), 0.32), ...cornerPlants(0.8, 1)]
        : desksAt([["left", -0.85], ["left", 0.85], ["right", -0.85], ["right", 0.85]], desks)),
    ],
  },
  server: {
    label: "Serverraum",
    direction: "east",
    capacity: 2,
    furnish: (desks) => [
      { piece: rug(1.3), at: { x: 0, z: -0.5 } },
      { piece: controlConsole(), at: { x: 0, z: -0.5 } },
      ...[-0.92, 0, 0.92].map((along) => against("back", serverRack(), 0.6, along)),
      ...desksAt([["right", 0], ["left", 0]], desks),
      ...(desks < 2 ? [-0.5, 0.5].map((along) => against("left", serverRack(), 0.6, along)) : []),
      ...cornerPlants(0.6, 0.6),
    ],
  },
  qa: {
    label: "Prüfstand",
    direction: "southEast",
    capacity: 2,
    furnish: (desks) => [{ piece: rug(1.5), at: { x: 0, z: -0.8 } }, against("back", testBench(), 0.48), ...desksAt([["left", 0], ["right", 0]], desks), ...(desks < 2 ? [against("right", deviceCabinet(), 0.44)] : []), ...cornerPlants(0.8, 0.8)],
  },
  lounge: {
    label: "Lounge",
    direction: "southWest",
    capacity: 0,
    furnish: () => [
      { piece: rug(1.55), at: { x: 1.3, z: -0.7 } },
      against("right", sofa(3), 0.62, -0.2),
      against("right", coffeeTable(), 2.24, -0.2),
      { piece: armchair(), at: { x: 0.2, z: 0.75 }, yaw: 2.35 },
      // Towards the camera everything stays low: nothing hides who is here.
      against("back", coffeeBar(), 0.46),
      against("left", bookshelf({ rows: 2, readable: true }), 0.32),
      { piece: kicker(), at: { x: -1.75, z: 0.45 } },
      ...cornerPlants(0.9, 0.9),
    ],
  },
};

/** The ring in the order work flows through it: idea, plan, code, operation, check, rest. */
export const ROOM_KINDS = Object.keys(ROOMS) as RoomKind[];

const ROOM_OF_ROLE: Record<string, RoomKind> = {
  ceo: "command",
  "product-analyst": "planning",
  "scrum-master": "planning",
  "tech-lead": "dev",
  "coding-agent": "dev",
  "qa-reviewer": "qa",
  "devops-release": "server",
};

/** A role without a room of its own works on the dev floor. */
export function roomOfRole(role: string): RoomKind {
  return ROOM_OF_ROLE[role] ?? "dev";
}
