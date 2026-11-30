import { box, cylinder, hexagon, type Part } from "../parts";
import { FACING, furniture, type Furniture } from "./furniture";

const DESK_HEIGHT = 0.72;
const SEAT_Z = 0.74;
const SEAT_HEIGHT = 0.46;

function chair(z: number): Part[] {
  return [
    box("fabric", [0.5, 0.09, 0.48], [0, SEAT_HEIGHT - 0.045, z], { bevel: 0.04 }),
    box("fabric", [0.46, 0.5, 0.08], [0, 0.82, z + 0.27], { bevel: 0.04, turn: [-0.1, 0, 0] }),
    box("dark", [0.06, 0.3, 0.04], [0, 0.6, z + 0.28]),
    cylinder("metal", 0.035, 0.34, [0, 0.25, z]),
    ...[0, 1, 2, 3, 4].map((spoke) => {
      const angle = (spoke / 5) * Math.PI * 2;
      return box("dark", [0.05, 0.04, 0.27], [Math.sin(angle) * 0.13, 0.06, z + Math.cos(angle) * 0.13], { turn: [0, angle, 0], bevel: 0.015 });
    }),
  ];
}

/** A workplace: desk, chair, drawers, lamp. The laptop is a fixture: it opens when its owner works. */
export function desk(width = 1.5): Furniture {
  const half = width / 2;
  const legHeight = DESK_HEIGHT - 0.06;
  return furniture({
    parts: [
      box("wood", [width, 0.05, 0.72], [0, DESK_HEIGHT - 0.025, 0], { bevel: 0.02 }),
      box("accent", [width - 0.08, 0.02, 0.03], [0, DESK_HEIGHT - 0.06, 0.34]),
      ...[-half + 0.12, half - 0.12].flatMap((x) => [
        box("dark", [0.05, legHeight, 0.05], [x, legHeight / 2, -0.28]),
        box("dark", [0.05, legHeight, 0.05], [x, legHeight / 2, 0.28]),
        box("dark", [0.05, 0.04, 0.6], [x, 0.02, 0], { bevel: 0.01 }),
      ]),
      box("woodDark", [0.36, 0.5, 0.5], [half - 0.32, 0.36, -0.05], { bevel: 0.02 }),
      ...[0.25, 0.42].map((y) => box("metal", [0.14, 0.015, 0.02], [half - 0.32, y, 0.21])),
      cylinder("pot", 0.045, 0.1, [half - 0.14, DESK_HEIGHT + 0.05, -0.2], 0.05),
      box("accent", [0.012, 0.12, 0.012], [half - 0.15, DESK_HEIGHT + 0.12, -0.2], { turn: [0.15, 0, 0.2] }),
      box("dark", [0.012, 0.12, 0.012], [half - 0.12, DESK_HEIGHT + 0.12, -0.21], { turn: [-0.1, 0, -0.2] }),
      box("paper", [0.22, 0.012, 0.3], [-half + 0.22, DESK_HEIGHT + 0.006, 0.02], { turn: [0, 0.2, 0] }),
      ...chair(SEAT_Z),
    ],
    footprints: [
      { at: { x: 0, z: 0 }, width, depth: 0.76 },
      { at: { x: 0, z: SEAT_Z }, width: 0.5, depth: 0.5 },
    ],
    stations: [{ kind: "desk", at: { x: 0, z: SEAT_Z }, yaw: FACING, approach: { x: 0.62, z: SEAT_Z + 0.2 }, seat: SEAT_HEIGHT }],
    fixtures: [
      { kind: "laptop", at: { x: 0, z: 0.06 }, y: DESK_HEIGHT },
      { kind: "lamp", at: { x: -half + 0.18, z: -0.22 }, y: DESK_HEIGHT },
    ],
  });
}

/** The wall board of the planning room; its face is drawn from the board data. */
export function wallBoard(): Furniture {
  return furniture({
    parts: [box("woodDark", [3.36, 1.72, 0.06], [0, 1.55, -0.03], { bevel: 0.02 }), box("metal", [3, 0.04, 0.12], [0, 0.68, 0.05], { bevel: 0.015 })],
    footprints: [{ at: { x: 0, z: 0 }, width: 3.4, depth: 0.3 }],
    fixtures: [{ kind: "board", at: { x: 0, z: 0.012 }, y: 1.55 }],
  });
}

export function serverRack(): Furniture {
  return furniture({
    parts: [
      box("dark", [0.72, 1.9, 0.7], [0, 0.99, 0], { bevel: 0.03 }),
      box("metal", [0.62, 1.74, 0.02], [0, 1, 0.355]),
      box("dark", [0.6, 0.06, 0.6], [0, 0.03, 0]),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.76, depth: 0.76 }],
    fixtures: [{ kind: "rack", at: { x: 0, z: 0.372 }, y: 1 }],
  });
}

/** Where QA tries things out: a bench with devices. */
export function testBench(): Furniture {
  return furniture({
    parts: [
      box("wood", [2, 0.06, 0.6], [0, 0.88, 0], { bevel: 0.02 }),
      box("woodDark", [1.9, 0.1, 0.5], [0, 0.2, 0], { bevel: 0.02 }),
      ...[-0.92, 0.92].map((x) => box("dark", [0.06, 0.86, 0.5], [x, 0.43, 0])),
      box("dark", [0.34, 0.24, 0.02], [-0.6, 1.03, 0.05], { turn: [-0.35, 0.2, 0], bevel: 0.01 }),
      box("glow", [0.3, 0.2, 0.004], [-0.6, 1.033, 0.063], { turn: [-0.35, 0.2, 0] }),
      box("dark", [0.11, 0.22, 0.02], [-0.18, 1.02, 0.06], { turn: [-0.35, 0, 0], bevel: 0.01 }),
      box("glow", [0.09, 0.19, 0.004], [-0.18, 1.023, 0.073], { turn: [-0.35, 0, 0] }),
      box("dark", [0.7, 0.44, 0.04], [0.52, 1.3, -0.1], { bevel: 0.015 }),
      box("glow", [0.64, 0.38, 0.004], [0.52, 1.3, -0.077]),
      box("metal", [0.06, 0.2, 0.06], [0.52, 1, -0.1]),
      box("metal", [0.24, 0.02, 0.18], [0.52, 0.92, -0.1]),
      box("accent", [0.3, 0.22, 0.3], [-0.5, 0.36, 0], { bevel: 0.02 }),
      box("pot", [0.36, 0.18, 0.3], [0.1, 0.34, 0], { bevel: 0.02 }),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 2.05, depth: 0.66 }],
  });
}

/** Spare parts and devices on a low cabinet. */
export function deviceCabinet(): Furniture {
  return furniture({
    parts: [
      box("woodDark", [1.7, 0.7, 0.46], [0, 0.39, 0], { bevel: 0.02 }),
      box("wood", [1.76, 0.04, 0.5], [0, 0.76, 0], { bevel: 0.012 }),
      ...[-0.56, 0, 0.56].flatMap((x) => [box("accent", [0.5, 0.28, 0.02], [x, 0.56, 0.235], { bevel: 0.01 }), box("wood", [0.5, 0.28, 0.02], [x, 0.24, 0.235], { bevel: 0.01 }), box("metal", [0.12, 0.015, 0.02], [x, 0.66, 0.25])]),
      box("dark", [0.3, 0.2, 0.22], [-0.5, 0.88, 0], { bevel: 0.02 }),
      box("glow", [0.22, 0.1, 0.005], [-0.5, 0.9, 0.112]),
      box("paper", [0.26, 0.14, 0.3], [0.05, 0.85, 0], { bevel: 0.015 }),
      box("accent", [0.22, 0.1, 0.24], [0.06, 0.97, 0.01], { turn: [0, 0.3, 0], bevel: 0.015 }),
      cylinder("metal", 0.09, 0.26, [0.55, 0.91, 0]),
      box("dark", [0.03, 0.26, 0.03], [0.55, 1.1, 0.03], { turn: [0.5, 0, 0] }),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 1.78, depth: 0.54 }],
  });
}

/** A standing console: operation at a glance. */
export function controlConsole(): Furniture {
  return furniture({
    parts: [
      hexagon("dark", 0.5, 0.06, [0, 0.03, 0], 0.46),
      cylinder("metal", 0.1, 0.86, [0, 0.47, 0], 0.07),
      hexagon("woodDark", 0.5, 0.06, [0, 0.93, 0]),
      ...[0, 1, 2].flatMap((side) => {
        const angle = (side / 3) * Math.PI * 2 + Math.PI / 6;
        const at = (reach: number): [number, number] => [Math.sin(angle) * reach, Math.cos(angle) * reach];
        const [x, z] = at(0.2);
        const [gx, gz] = at(0.224);
        return [box("dark", [0.42, 0.28, 0.03], [x, 1.12, z], { turn: [0, angle, 0], bevel: 0.012 }), box("glow", [0.37, 0.23, 0.004], [gx, 1.12, gz], { turn: [0, angle, 0] })];
      }),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.86, depth: 0.86 }],
  });
}

/** The table in the middle of the forum: six places, each facing one corner of the room. */
export function forumTable(): Furniture {
  const places = Array.from({ length: 6 }, (_, index) => {
    const angle = (index * Math.PI) / 3 + Math.PI / 6;
    const direction = { x: Math.sin(angle), z: Math.cos(angle) };
    return {
      kind: "meeting" as const,
      at: { x: direction.x * 1.2, z: direction.z * 1.2 },
      yaw: angle + Math.PI,
      approach: { x: direction.x * 1.36, z: direction.z * 1.36 },
    };
  });
  return furniture({
    parts: [
      hexagon("wood", 0.86, 0.07, [0, 0.94, 0]),
      hexagon("accent", 0.8, 0.03, [0, 0.885, 0]),
      cylinder("dark", 0.2, 0.84, [0, 0.45, 0], 0.11),
      hexagon("dark", 0.44, 0.05, [0, 0.025, 0], 0.4),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 1.3, depth: 1.3 }],
    stations: places,
    fixtures: [{ kind: "hologram", at: { x: 0, z: 0 }, y: 0.98 }],
  });
}
