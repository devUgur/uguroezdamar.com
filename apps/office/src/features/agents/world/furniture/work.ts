import { box, cylinder, hexagon, ring, sphere, type Part } from "../parts";
import { CHAIR_SEAT, DESK_HEIGHT, FACING, furniture, type Furniture } from "./furniture";

const SEAT_Z = 0.62;

function chair(z: number): Part[] {
  return [
    box("fabric", [0.46, 0.1, 0.44], [0, CHAIR_SEAT - 0.05, z], { bevel: 0.045 }),
    box("fabric", [0.42, 0.42, 0.09], [0, 0.64, z + 0.24], { bevel: 0.045, turn: [-0.12, 0, 0] }),
    box("woodDark", [0.07, 0.22, 0.04], [0, 0.42, z + 0.25]),
    cylinder("metal", 0.03, 0.26, [0, 0.18, z]),
    ...[0, 1, 2, 3, 4].map((spoke) => {
      const angle = (spoke / 5) * Math.PI * 2;
      return box("dark", [0.05, 0.04, 0.24], [Math.sin(angle) * 0.12, 0.05, z + Math.cos(angle) * 0.12], { turn: [0, angle, 0], bevel: 0.015 });
    }),
  ];
}

/** Lamp with a shade, for desks and side tables. */
export function tableLamp(x: number, y: number, z: number): Part[] {
  return [cylinder("brass", 0.06, 0.02, [x, y + 0.01, z]), cylinder("brass", 0.012, 0.2, [x, y + 0.11, z]), cylinder("warm", 0.1, 0.12, [x, y + 0.26, z], 0.065)];
}

function mug(x: number, y: number, z: number, slot: Part["slot"] = "accent"): Part[] {
  return [cylinder(slot, 0.032, 0.07, [x, y + 0.035, z]), ring(slot, 0.022, 0.007, [x + 0.04, y + 0.036, z])];
}

function photoFrame(x: number, y: number, z: number, yaw: number): Part[] {
  return [box("brass", [0.13, 0.11, 0.015], [x, y + 0.06, z], { turn: [-0.2, yaw, 0], bevel: 0.006 }), box("paper", [0.1, 0.08, 0.004], [x + Math.sin(yaw) * 0.009, y + 0.061, z + 0.009], { turn: [-0.2, yaw, 0] })];
}

/** A workplace with things people put on a desk. The laptop is a fixture: it opens when its owner works. */
export function desk(width = 1.5): Furniture {
  const half = width / 2;
  const top = DESK_HEIGHT;
  const legHeight = top - 0.06;
  return furniture({
    parts: [
      box("wood", [width, 0.055, 0.7], [0, top - 0.0275, 0], { bevel: 0.022 }),
      ...[-half + 0.1, half - 0.1].flatMap((x) => [-0.27, 0.27].map((z) => cylinder("woodDark", 0.026, legHeight, [x, legHeight / 2, z], 0.036))),
      box("woodLight", [0.38, 0.4, 0.5], [half - 0.32, 0.38, -0.05], { bevel: 0.02 }),
      ...[0.28, 0.46].map((y) => sphere("brass", [0.018, 0.018, 0.018], [half - 0.32, y, 0.21])),
      // A pinboard-like back panel keeps the desk cosy from the front.
      box("accent", [width - 0.2, 0.22, 0.025], [0, top + 0.1, -0.335], { bevel: 0.01 }),
      ...tableLamp(-half + 0.17, top, -0.2),
      ...mug(half - 0.36, top, 0.2),
      ...photoFrame(half - 0.18, top, -0.18, -0.3),
      box("paper", [0.2, 0.012, 0.27], [-half + 0.24, top + 0.006, 0.12], { turn: [0, 0.22, 0] }),
      box("accent", [0.17, 0.03, 0.22], [-half + 0.23, top + 0.026, 0.13], { turn: [0, -0.12, 0], bevel: 0.006 }),
      cylinder("pot", 0.045, 0.08, [half - 0.16, top + 0.04, 0.16], 0.055),
      ...[0, 1, 2, 3, 4].map((leaf) => sphere("leafLight", [0.028, 0.06, 0.028], [half - 0.16 + Math.sin(leaf * 1.26) * 0.035, top + 0.13, 0.16 + Math.cos(leaf * 1.26) * 0.035], [Math.cos(leaf * 1.26) * 0.4, 0, -Math.sin(leaf * 1.26) * 0.4])),
      box("metal", [0.36, 0.018, 0.25], [0, top + 0.009, 0.14]),
      box("dark", [0.31, 0.004, 0.12], [0, top + 0.019, 0.11]),
      ...chair(SEAT_Z),
    ],
    footprints: [
      { at: { x: 0, z: 0 }, width, depth: 0.76 },
      { at: { x: 0, z: SEAT_Z }, width: 0.5, depth: 0.5 },
    ],
    stations: [{ kind: "desk", at: { x: 0, z: SEAT_Z }, yaw: FACING, approach: { x: 0.64, z: SEAT_Z + 0.2 }, seat: CHAIR_SEAT }],
    fixtures: [
      { kind: "laptop", at: { x: 0, z: 0.14 }, y: top },
      // A nameplate at the front edge, only where a machine names its workplace.
      { kind: "sign", at: { x: -0.4, z: 0.29 }, y: top },
    ],
    glows: [{ at: { x: 0, z: 0.1 }, radius: 1.1 }],
  });
}

export function serverRack(): Furniture {
  return furniture({
    parts: [
      box("dark", [0.72, 1.72, 0.66], [0, 0.9, 0], { bevel: 0.05 }),
      box("woodLight", [0.76, 0.08, 0.7], [0, 1.8, 0], { bevel: 0.03 }),
      box("woodLight", [0.76, 0.08, 0.7], [0, 0.05, 0], { bevel: 0.03 }),
      box("metal", [0.6, 1.5, 0.02], [0, 0.92, 0.33]),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.78, depth: 0.74 }],
    fixtures: [{ kind: "rack", at: { x: 0, z: 0.346 }, y: 0.92 }],
  });
}

const SOCKET_STEP = 0.26;
/** Heights of the two rows of sockets: the plugs of the tool servers above, a row more below. */
const SOCKET_ROWS = [1.5, 1.16];

/**
 * The patch panel of the server room, on the wall: a socket for every connection over MCP. The plugs are fixtures, so
 * the world can plug in a tool server or a device and leave the other sockets free; the cables run down into a duct.
 */
export function patchPanel(columns: number): Furniture {
  const width = columns * SOCKET_STEP + 0.16;
  const sockets = SOCKET_ROWS.flatMap((y) => Array.from({ length: columns }, (_, column) => ({ x: (column - (columns - 1) / 2) * SOCKET_STEP, y })));
  return furniture({
    parts: [
      box("dark", [width, 0.72, 0.04], [0, 1.33, 0.02], { bevel: 0.015 }),
      box("metal", [width + 0.04, 0.05, 0.07], [0, 1.715, 0.035], { bevel: 0.01 }),
      box("accent", [width - 0.1, 0.035, 0.012], [0, 1.66, 0.046]),
      ...sockets.flatMap(({ x, y }) => [box("metal", [0.15, 0.15, 0.014], [x, y, 0.047], { bevel: 0.006 }), box("dark", [0.07, 0.09, 0.006], [x, y, 0.056])]),
      // The duct on the floor that takes the cables.
      box("metal", [width, 0.07, 0.2], [0, 0.035, 0.12], { bevel: 0.012 }),
    ],
    footprints: [{ at: { x: 0, z: 0.12 }, width, depth: 0.3 }],
    fixtures: sockets.map(({ x, y }) => ({ kind: "socket" as const, at: { x, z: 0.06 }, y })),
  });
}

/**
 * A model provider's place: a plinth under a glass case. The core inside is a fixture, so the world can light it in
 * the provider's color and let it pulse with its use; a case without provider stays dark.
 */
export function modelCore(): Furniture {
  return furniture({
    parts: [
      hexagon("woodDark", 0.3, 0.08, [0, 0.04, 0], 0.28),
      cylinder("metal", 0.17, 0.66, [0, 0.41, 0], 0.15),
      hexagon("wood", 0.27, 0.05, [0, 0.765, 0]),
      cylinder("glass", 0.21, 0.62, [0, 1.1, 0]),
      hexagon("metal", 0.23, 0.035, [0, 1.43, 0]),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.62, depth: 0.62 }],
    fixtures: [{ kind: "core", at: { x: 0, z: 0 }, y: 0.79 }],
  });
}

const SHELF_ROWS = 3;
const SHELF_BINDERS = 8;
const BINDER_STEP = 0.205;
const SHELF_ROW = 0.52;

/**
 * A tall shelf of the archive: one binder per repository. The binders are fixtures, each with its place, so the world
 * can fill them with the projects and leave the rest of the boards empty.
 */
export function archiveShelf(readable = false): Furniture {
  const width = SHELF_BINDERS * BINDER_STEP + 0.2;
  const height = SHELF_ROWS * SHELF_ROW + 0.16;
  return furniture({
    parts: [
      ...[-width / 2, width / 2].map((x) => box("wood", [0.06, height, 0.4], [x, height / 2, 0], { bevel: 0.016 })),
      box("woodDark", [width, height - 0.04, 0.03], [0, height / 2, -0.185]),
      ...Array.from({ length: SHELF_ROWS + 1 }, (_, row) => box("wood", [width + 0.04, 0.04, 0.38], [0, 0.08 + row * SHELF_ROW, 0], { bevel: 0.01 })),
      box("woodLight", [width + 0.1, 0.06, 0.44], [0, height + 0.02, 0], { bevel: 0.02 }),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: width + 0.1, depth: 0.46 }],
    stations: readable ? [{ kind: "shelf", at: { x: 0, z: 0.62 }, yaw: FACING, approach: { x: 0, z: 0.7 } }] : [],
    fixtures: Array.from({ length: SHELF_ROWS * SHELF_BINDERS }, (_, index) => ({
      kind: "binder" as const,
      at: { x: (index % SHELF_BINDERS - (SHELF_BINDERS - 1) / 2) * BINDER_STEP, z: 0.02 },
      // From the top down: the first projects stand at eye level.
      y: 0.1 + (SHELF_ROWS - 1 - Math.floor(index / SHELF_BINDERS)) * SHELF_ROW,
    })),
  });
}

/** Where QA tries things out: a workbench with devices and tools. */
export function testBench(): Furniture {
  const top = COUNTER;
  return furniture({
    parts: [
      box("wood", [2, 0.06, 0.6], [0, top - 0.03, 0], { bevel: 0.022 }),
      box("woodLight", [1.84, 0.05, 0.46], [0, 0.2, 0], { bevel: 0.015 }),
      ...[-0.9, 0.9].flatMap((x) => [-0.22, 0.22].map((z) => box("woodDark", [0.08, top - 0.06, 0.08], [x, (top - 0.06) / 2, z], { bevel: 0.015 }))),
      box("dark", [0.32, 0.23, 0.02], [-0.62, top + 0.12, 0.05], { turn: [-0.35, 0.2, 0], bevel: 0.01 }),
      box("screen", [0.28, 0.19, 0.004], [-0.62, top + 0.123, 0.063], { turn: [-0.35, 0.2, 0] }),
      box("dark", [0.1, 0.2, 0.02], [-0.2, top + 0.1, 0.06], { turn: [-0.35, 0, 0], bevel: 0.01 }),
      box("screen", [0.08, 0.17, 0.004], [-0.2, top + 0.103, 0.073], { turn: [-0.35, 0, 0] }),
      box("woodDark", [0.62, 0.42, 0.04], [0.5, top + 0.36, -0.1], { bevel: 0.02 }),
      box("screen", [0.54, 0.34, 0.004], [0.5, top + 0.36, -0.077]),
      box("metal", [0.05, 0.18, 0.05], [0.5, top + 0.08, -0.1]),
      box("metal", [0.22, 0.02, 0.16], [0.5, top + 0.01, -0.1], { bevel: 0.008 }),
      ...mug(0.86, top, 0.1, "blossom"),
      box("accent", [0.36, 0.24, 0.32], [-0.5, 0.35, 0], { bevel: 0.04 }),
      box("cushion", [0.36, 0.2, 0.32], [0.05, 0.33, 0], { bevel: 0.04 }),
      box("woodLight", [0.34, 0.28, 0.3], [0.58, 0.37, 0], { bevel: 0.02 }),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 2.05, depth: 0.66 }],
  });
}

const COUNTER = 0.78;

/** Parts and devices on a low cabinet, with a microscope. */
export function deviceCabinet(): Furniture {
  return furniture({
    parts: [
      box("woodLight", [1.66, 0.64, 0.44], [0, 0.36, 0], { bevel: 0.03 }),
      box("wood", [1.74, 0.045, 0.5], [0, 0.7, 0], { bevel: 0.018 }),
      ...[-0.54, 0, 0.54].flatMap((x) => [0.52, 0.22].flatMap((y) => [box("accent", [0.48, 0.25, 0.02], [x, y, 0.225], { bevel: 0.012 }), sphere("brass", [0.02, 0.02, 0.02], [x, y + 0.04, 0.245])])),
      cylinder("metal", 0.1, 0.03, [0.5, 0.735, 0]),
      box("metal", [0.04, 0.26, 0.05], [0.5, 0.86, -0.06], { turn: [0.15, 0, 0], bevel: 0.012 }),
      cylinder("dark", 0.032, 0.17, [0.5, 0.94, 0.02], 0.032, [0.5, 0, 0]),
      box("paper", [0.26, 0.12, 0.3], [0, 0.78, 0], { bevel: 0.015 }),
      box("blossom", [0.22, 0.07, 0.25], [0.02, 0.875, 0.01], { turn: [0, 0.3, 0], bevel: 0.012 }),
      cylinder("pot", 0.09, 0.14, [-0.55, 0.79, 0], 0.11),
      ...[0, 1, 2, 3, 4, 5].map((leaf) => sphere("leaf", [0.05, 0.13, 0.03], [-0.55 + Math.sin(leaf) * 0.07, 0.97, Math.cos(leaf) * 0.07], [Math.cos(leaf) * 0.5, leaf, -Math.sin(leaf) * 0.5])),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 1.78, depth: 0.54 }],
  });
}

/** A standing console: operation at a glance. */
export function controlConsole(): Furniture {
  return furniture({
    parts: [
      cylinder("woodDark", 0.4, 0.06, [0, 0.03, 0], 0.36),
      cylinder("wood", 0.1, 0.72, [0, 0.4, 0], 0.07),
      hexagon("wood", 0.5, 0.06, [0, 0.79, 0]),
      ...[0, 1, 2].flatMap((side) => {
        const angle = (side / 3) * Math.PI * 2 + Math.PI / 6;
        const [x, z] = [Math.sin(angle) * 0.2, Math.cos(angle) * 0.2];
        const [gx, gz] = [Math.sin(angle) * 0.224, Math.cos(angle) * 0.224];
        return [box("woodDark", [0.4, 0.27, 0.035], [x, 0.97, z], { turn: [0, angle, 0], bevel: 0.014 }), box("screen", [0.34, 0.21, 0.004], [gx, 0.97, gz], { turn: [0, angle, 0] })];
      }),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.86, depth: 0.86 }],
  });
}

/** The table in the middle of the forum: six places, each facing one corner of the room. */
export function forumTable(): Furniture {
  const top = COUNTER;
  const places = Array.from({ length: 6 }, (_, index) => {
    const angle = (index * Math.PI) / 3 + Math.PI / 6;
    const direction = { x: Math.sin(angle), z: Math.cos(angle) };
    return {
      kind: "meeting" as const,
      at: { x: direction.x * 1.14, z: direction.z * 1.14 },
      yaw: angle + Math.PI,
      approach: { x: direction.x * 1.36, z: direction.z * 1.36 },
    };
  });
  return furniture({
    parts: [
      hexagon("wood", 0.86, 0.07, [0, top, 0]),
      hexagon("woodDark", 0.8, 0.03, [0, top - 0.05, 0]),
      cylinder("woodDark", 0.2, top - 0.06, [0, (top - 0.06) / 2, 0], 0.12),
      hexagon("woodDark", 0.44, 0.05, [0, 0.025, 0], 0.4),
      // Flowers, plans and mugs.
      cylinder("glass", 0.07, 0.16, [0, top + 0.11, 0], 0.085),
      cylinder("accent", 0.066, 0.1, [0, top + 0.085, 0], 0.075),
      ...[0, 1, 2, 3, 4, 5, 6].flatMap((stem) => {
        const x = Math.sin(stem * 0.9) * (stem ? 0.07 : 0);
        const z = Math.cos(stem * 0.9) * (stem ? 0.07 : 0);
        return [cylinder("leaf", 0.007, 0.18, [x * 0.7, top + 0.25, z * 0.7]), sphere(stem % 2 ? "blossom" : "sunny", [0.045, 0.04, 0.045], [x, top + 0.35, z])];
      }),
      box("paper", [0.34, 0.008, 0.24], [0.34, top + 0.04, 0.3], { turn: [0, 0.5, 0] }),
      box("paper", [0.28, 0.008, 0.2], [-0.4, top + 0.04, -0.22], { turn: [0, -0.4, 0] }),
      ...mug(-0.3, top + 0.035, 0.38),
      ...mug(0.46, top + 0.035, -0.22, "blossom"),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 1.3, depth: 1.3 }],
    stations: places,
  });
}
