import { armchair, barTable, beanbag, bookshelf, catBasket, coffeeBar, coffeeTable, fireplace, floorLamp, fridge, guestChair, kicker, plant, rug, sofa } from "./furniture/rest";
import type { Furniture } from "./furniture/furniture";
import { archiveShelf, controlConsole, desk, deviceCabinet, forumTable, modelCore, patchPanel, serverRack, testBench } from "./furniture/work";
import type { WallStyle } from "./furniture/walls";
import { rotate, type Vec2 } from "./geometry";
import { APOTHEM, type Direction } from "./hex";

export type RoomKind = "forum" | "command" | "planning" | "dev" | "qa" | "server" | "lounge" | "archive" | "models";

export interface PlacedPiece {
  piece: Furniture;
  at: Vec2;
  yaw?: number;
}

export type Wall = "back" | "left" | "right";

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
  floor: "planks" | "tiles";
  walls: Record<Wall, WallStyle>;
  /** False: the room has no cell in the ring and starts one step further out, behind the ring room in its direction. */
  ring?: boolean;
  /**
   * What the room keeps for the company's connections. When it is full, the next room of its kind is built behind it,
   * outward: sockets hold services (MCP tool servers and devices), binders the repositories, cores the model providers.
   */
  holds?: "socket" | "binder" | "core";
  furnish: (fit: RoomFit) => PlacedPiece[];
}

/** What a room is furnished for. */
export interface RoomFit {
  desks: number;
  /** The first room of its kind; the rooms behind it are annexes. */
  first: boolean;
  /** Another room stands behind this one: the middle of the back wall is its door. */
  through: boolean;
}

export const WALL_YAW: Record<Wall, number> = { back: 0, left: Math.PI / 3, right: -Math.PI / 3 };
const DESK_DEPTH = 0.56;

/** Puts a piece with its back to one of the three outer walls. `depth`: from the wall to the middle of the piece. */
function against(wall: Wall, piece: Furniture, depth: number, along = 0): PlacedPiece {
  const yaw = WALL_YAW[wall];
  return { piece, at: rotate({ x: along, z: depth - APOTHEM }, yaw), yaw };
}

/** The two corners beside the doors, where nobody walks. */
function corners(left: Furniture, right: Furniture): PlacedPiece[] {
  return [
    { piece: left, at: { x: 0.5 - APOTHEM, z: -0.05 } },
    { piece: right, at: { x: APOTHEM - 0.5, z: -0.05 } },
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
    floor: "planks",
    walls: { back: "gallery", left: "gallery", right: "gallery" },
    furnish: () => [
      { piece: rug(1.85), at: { x: 0, z: 0 } },
      { piece: forumTable(), at: { x: 0, z: 0 } },
      { piece: barTable(3, -Math.PI / 2), at: { x: 3, z: 0 } },
      { piece: barTable(3, Math.PI / 2), at: { x: -3, z: 0 } },
      ...[1, 2, 4, 5].map((corner) => ({ piece: corner % 2 ? plant(1.1) : plant(0.85), at: { x: Math.cos((corner * Math.PI) / 3) * 3.72, z: Math.sin((corner * Math.PI) / 3) * 3.72 } })),
    ],
  },
  command: {
    label: "Leitung",
    direction: "west",
    capacity: 1,
    floor: "planks",
    walls: { back: "window", left: "gallery", right: "shelves" },
    // The only desk that faces the room: whoever leads sees everybody come in. With the model room behind it, the desk
    // moves aside and leaves the door free.
    furnish: ({ desks, through }) => [
      { piece: rug(1.7), at: { x: 0, z: -1.5 } },
      ...(desks ? [{ piece: desk(1.8), at: { x: through ? -1 : 0, z: -2.05 }, yaw: Math.PI }] : []),
      against("right", bookshelf({ rows: 2 }), 0.32),
      { piece: guestChair(), at: { x: through ? -1.5 : -0.85, z: -0.35 }, yaw: Math.PI - 0.45 },
      against("left", floorLamp(), 0.5, -1.1),
      against("left", plant(1), 0.55, 0.9),
      ...corners(plant(0.8), plant(1.1)),
    ],
  },
  planning: {
    label: "Planung",
    direction: "northWest",
    capacity: 2,
    floor: "planks",
    // The board hangs on the side towards the dev floor: the back wall is the door to the archive.
    walls: { back: "notes", left: "window", right: "board" },
    furnish: ({ desks }) => [
      { piece: rug(1.6), at: { x: 0, z: -0.9 } },
      { piece: beanbag(), at: { x: -0.5, z: -1.5 }, yaw: 0.5 },
      { piece: beanbag(), at: { x: 0.55, z: -1.35 }, yaw: -0.6 },
      ...desksAt([["right", 0], ["left", 0]], desks),
      ...corners(floorLamp(), plant(1)),
    ],
  },
  dev: {
    label: "Entwicklung",
    direction: "northEast",
    capacity: 4,
    floor: "planks",
    // The repositories hang where one sees them from the default camera, also above a full row of desks.
    walls: { back: "window", left: "projects", right: "brick" },
    // A full room leaves its back wall free: there the next one begins.
    furnish: ({ desks }) => [
      { piece: rug(1.5), at: { x: 0, z: -0.5 } },
      ...(desks < 3
        ? [...desksAt([["back", -0.9], ["back", 0.9]], desks), against("right", bookshelf({ rows: 3 }), 0.32), { piece: beanbag(), at: { x: 0.2, z: -0.5 }, yaw: 0.3 }, ...corners(plant(0.9), floorLamp())]
        : desksAt([["left", -0.85], ["left", 0.85], ["right", -0.85], ["right", 0.85]], desks)),
    ],
  },
  server: {
    label: "Serverraum",
    direction: "east",
    capacity: 2,
    floor: "tiles",
    walls: { back: "brick", left: "window", right: "gallery" },
    holds: "socket",
    // A plug per service in the patch panel, the racks are the office's own servers. The first room keeps its desks
    // and the console; an annex has panels and racks along every wall.
    furnish: ({ desks, first, through }) => [
      { piece: rug(1.3), at: { x: 0, z: -0.5 } },
      ...(first ? [{ piece: controlConsole(), at: { x: 0, z: -0.5 } }] : []),
      ...(through
        ? [-1.4, 1.4].map((along) => against("back", patchPanel(3), 0.12, along))
        : [against("back", patchPanel(5), 0.12), ...[-1.55, 1.55].map((along) => against("back", serverRack(), 0.6, along))]),
      ...(first ? [] : (["left", "right"] as const).flatMap((wall) => [against(wall, patchPanel(4), 0.12, 0.45), against(wall, serverRack(), 0.6, -1.15)])),
      ...desksAt([["right", 0], ["left", 0]], desks),
      ...(first && desks < 2 ? [against("left", plant(1), 0.55, -0.8), against("left", floorLamp(), 0.5, 0.8)] : []),
      ...corners(plant(0.7), plant(0.8)),
    ],
  },
  qa: {
    label: "Prüfstand",
    direction: "southEast",
    capacity: 2,
    floor: "tiles",
    walls: { back: "notes", left: "window", right: "shelves" },
    furnish: ({ desks }) => [
      { piece: rug(1.5), at: { x: 0, z: -0.8 } },
      against("back", testBench(), 0.48),
      ...desksAt([["left", 0], ["right", 0]], desks),
      ...(desks < 2 ? [against("right", deviceCabinet(), 0.44)] : []),
      { piece: guestChair(), at: { x: 0.3, z: -0.5 }, yaw: 0.6 },
      ...corners(floorLamp(), plant(0.85)),
    ],
  },
  lounge: {
    label: "Lounge",
    direction: "southWest",
    capacity: 0,
    floor: "planks",
    walls: { back: "gallery", left: "window", right: "brick" },
    furnish: () => [
      { piece: rug(1.55), at: { x: 1.15, z: -0.75 } },
      against("right", sofa(3), 0.62, -0.72),
      against("right", coffeeTable(), 2.24, -0.6),
      against("right", fireplace(), 0.34, 1.32),
      { piece: armchair(), at: { x: 0.35, z: 0.5 }, yaw: 2.2 },
      // Towards the camera everything stays low: nothing hides who is here.
      against("back", coffeeBar(), 0.46, 0.15),
      against("back", fridge(), 0.46, -1.45),
      against("left", bookshelf({ rows: 2, readable: true }), 0.32, 0.5),
      against("left", plant(0.7), 0.5, -0.85),
      { piece: kicker(), at: { x: -1.6, z: 0.5 } },
      { piece: catBasket(), at: { x: -1, z: -1.35 } },
      { piece: floorLamp(), at: { x: 0.5 - APOTHEM, z: -0.05 } },
    ],
  },
  archive: {
    label: "Archiv",
    // Behind the planning room, where projects begin; it is only built once there is a project.
    direction: "northWest",
    ring: false,
    holds: "binder",
    capacity: 0,
    floor: "planks",
    walls: { back: "brick", left: "gallery", right: "brick" },
    furnish: ({ first, through }) => [
      { piece: rug(1.45), at: { x: 0, z: -0.7 } },
      against("left", archiveShelf(first), 0.3),
      against("right", archiveShelf(), 0.3),
      ...(through ? [] : [against("back", archiveShelf(), 0.3)]),
      { piece: armchair(), at: { x: -0.35, z: -0.2 }, yaw: 0.5 },
      { piece: floorLamp(), at: { x: 0.45, z: -0.15 } },
      ...corners(plant(0.9), plant(0.75)),
    ],
  },
  models: {
    label: "Modelle",
    // Behind the lead's office: what the company thinks with. Only built once a provider has a key.
    direction: "west",
    ring: false,
    holds: "core",
    capacity: 0,
    floor: "tiles",
    walls: { back: "brick", left: "window", right: "brick" },
    // A case per provider along the walls, the most used beside the door; the middle stays free to walk round.
    furnish: ({ through }) => [
      { piece: rug(1.5), at: { x: 0, z: -0.6 } },
      ...(through ? [-1.35, 1.35] : [-1.35, 0, 1.35]).map((along) => against("back", modelCore(), 0.55, along)),
      ...(["left", "right"] as const).flatMap((wall) => [-0.95, 0.95].map((along) => against(wall, modelCore(), 0.55, along))),
      { piece: armchair(), at: { x: 0, z: 0.1 }, yaw: Math.PI },
      ...corners(plant(0.9), floorLamp()),
    ],
  },
};

/** The forum and the ring in the order work flows through it: idea, plan, code, operation, check, rest. */
export const ROOM_KINDS = Object.keys(ROOMS) as RoomKind[];

/**
 * Who answers for a room and which steps of the workflows happen there (docs/architecture/agents-operating-model.md).
 * The Office shows it in the room menu, so one sees where to look for which work.
 */
export const ROOM_DUTIES: Record<RoomKind, string> = {
  forum: "Besprechungen mit dir und Übergaben zwischen den Rollen",
  command: "Assistent: Gespräche, Eingang neuer Vorhaben, Rückfragen",
  planning: "Planer: Anforderungen, Backlog und Sprints",
  dev: "Entwickler je Arbeitsplatz: Umsetzung der Tickets",
  server: "Plattform: Verteilen, Merge, Issues; DevOps. Ein Stecker je Werkzeug-Server (MCP), ein Funkstecker je MCP-Gerät",
  qa: "QA-Reviewer: unabhängige Prüfung jedes Pull Requests",
  lounge: "Wer gerade nichts zu tun hat",
  archive: "Projekte und ihre Repositories: ein Ordner je Repository",
  models: "Die Modellanbieter, mit denen die Agenten denken: ein Kern je Anbieter",
};

const ROOM_OF_ROLE: Record<string, RoomKind> = {
  // The chef's role is "chief" since migration 0007; "ceo" stays for data from before.
  chief: "command",
  ceo: "command",
  "product-analyst": "planning",
  "scrum-master": "planning",
  designer: "planning",
  "tech-lead": "dev",
  "coding-agent": "dev",
  "qa-reviewer": "qa",
  "devops-release": "server",
};

/** A role without a room of its own works on the dev floor. */
export function roomOfRole(role: string): RoomKind {
  return ROOM_OF_ROLE[role] ?? "dev";
}
