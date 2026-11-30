import { box, cylinder, hexagon, sphere, type Part } from "../parts";
import { FACING, furniture, type Furniture } from "./furniture";

const SOFA_SEAT = 0.42;

/** Its back is at -z: whoever sits looks into the room (+z). */
export function sofa(seats = 3): Furniture {
  const width = seats * 0.68 + 0.36;
  const xs = Array.from({ length: seats }, (_, index) => (index - (seats - 1) / 2) * 0.68);
  return furniture({
    parts: [
      box("fabric", [width, 0.24, 0.82], [0, 0.2, 0], { bevel: 0.06 }),
      box("fabric", [width, 0.62, 0.24], [0, 0.48, -0.32], { bevel: 0.08 }),
      ...[-1, 1].map((side) => box("fabric", [0.18, 0.46, 0.82], [side * (width / 2 - 0.09), 0.36, 0], { bevel: 0.07 })),
      ...xs.map((x) => box("cushion", [0.64, 0.14, 0.6], [x, SOFA_SEAT - 0.06, 0.08], { bevel: 0.05 })),
      box("accent", [0.34, 0.32, 0.12], [-width / 2 + 0.38, 0.6, -0.14], { bevel: 0.05, turn: [-0.3, 0.4, 0.1] }),
      ...[-1, 1].flatMap((x) => [-0.3, 0.3].map((z) => cylinder("woodDark", 0.03, 0.1, [x * (width / 2 - 0.12), 0.05, z]))),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width, depth: 0.84 }],
    stations: xs.map((x) => ({ kind: "sofa" as const, at: { x, z: 0.08 }, yaw: 0, approach: { x, z: 0.76 }, seat: SOFA_SEAT })),
  });
}

export function armchair(): Furniture {
  return furniture({
    parts: [
      box("cushion", [0.82, 0.24, 0.76], [0, 0.22, 0], { bevel: 0.07 }),
      box("cushion", [0.82, 0.6, 0.22], [0, 0.5, -0.28], { bevel: 0.08 }),
      ...[-1, 1].map((side) => box("cushion", [0.16, 0.42, 0.72], [side * 0.34, 0.38, 0], { bevel: 0.06 })),
      box("fabric", [0.5, 0.14, 0.52], [0, SOFA_SEAT - 0.06, 0.06], { bevel: 0.05 }),
      ...[-1, 1].flatMap((x) => [-0.28, 0.28].map((z) => cylinder("woodDark", 0.03, 0.1, [x * 0.3, 0.05, z]))),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.84, depth: 0.78 }],
    stations: [{ kind: "sofa", at: { x: 0, z: 0.06 }, yaw: 0, approach: { x: 0, z: 0.72 }, seat: SOFA_SEAT }],
  });
}

export function coffeeTable(): Furniture {
  return furniture({
    parts: [
      hexagon("wood", 0.42, 0.05, [0, 0.36, 0]),
      cylinder("dark", 0.05, 0.34, [0, 0.17, 0]),
      hexagon("dark", 0.26, 0.03, [0, 0.015, 0]),
      box("paper", [0.24, 0.025, 0.3], [0.08, 0.4, 0.04], { turn: [0, 0.5, 0] }),
      cylinder("pot", 0.045, 0.09, [-0.18, 0.43, -0.08], 0.05),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.6, depth: 0.6 }],
  });
}

/** Counter with the coffee machine and cups; two can wait for their coffee. */
export function coffeeBar(): Furniture {
  return furniture({
    parts: [
      box("woodDark", [2.2, 0.9, 0.56], [0, 0.45, 0], { bevel: 0.02 }),
      box("wood", [2.28, 0.05, 0.62], [0, 0.925, 0], { bevel: 0.015 }),
      ...[-0.72, 0, 0.72].map((x) => box("accent", [0.64, 0.76, 0.02], [x, 0.46, 0.285], { bevel: 0.01 })),
      ...[0.2, 0.34, 0.48].map((x) => cylinder("paper", 0.045, 0.09, [x, 0.995, 0.06], 0.055)),
      cylinder("leaf", 0.16, 0.2, [0.92, 1.05, -0.05], 0.05),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 2.3, depth: 0.66 }],
    stations: [-0.62, 0.3].map((x) => ({ kind: "coffee" as const, at: { x, z: 0.62 }, yaw: FACING, approach: { x, z: 0.7 } })),
    fixtures: [{ kind: "coffee", at: { x: -0.62, z: -0.02 }, y: 0.95 }],
  });
}

/** A high table: whoever stands here with somebody else talks. */
export function barTable(places = 3, firstAngle = 0): Furniture {
  return furniture({
    parts: [
      cylinder("wood", 0.36, 0.05, [0, 1.02, 0]),
      cylinder("metal", 0.035, 1, [0, 0.5, 0]),
      cylinder("dark", 0.24, 0.03, [0, 0.015, 0]),
      cylinder("pot", 0.04, 0.12, [0.06, 1.1, -0.06], 0.03),
      sphere("leaf", [0.08, 0.09, 0.08], [0.06, 1.22, -0.06]),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.5, depth: 0.5 }],
    stations: Array.from({ length: places }, (_, index) => {
      const angle = firstAngle + (index - (places - 1) / 2) * 1.5;
      const x = Math.sin(angle);
      const z = Math.cos(angle);
      return { kind: "bar" as const, at: { x: x * 0.66, z: z * 0.66 }, yaw: angle + Math.PI, approach: { x: x * 0.78, z: z * 0.78 } };
    }),
  });
}

/** Table football for two; alone one only waits for the other. */
export function kicker(): Furniture {
  const rods: Part[] = [-0.42, -0.14, 0.14, 0.42].flatMap((x, index) => [
    cylinder("metal", 0.015, 1.06, [x, 0.92, 0], 0.015, [Math.PI / 2, 0, 0]),
    ...[-0.18, 0, 0.18].map((z) => box(index % 2 ? "accent" : "paper", [0.05, 0.12, 0.05], [x, 0.88, z], { bevel: 0.01 })),
  ]);
  return furniture({
    parts: [
      box("woodDark", [1.3, 0.28, 0.72], [0, 0.78, 0], { bevel: 0.02 }),
      box("leaf", [1.14, 0.02, 0.56], [0, 0.915, 0]),
      ...rods,
      ...[-1, 1].flatMap((x) => [-0.28, 0.28].map((z) => box("wood", [0.09, 0.66, 0.09], [x * 0.54, 0.33, z], { bevel: 0.01 }))),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 1.34, depth: 0.8 }],
    stations: [
      { kind: "kicker", at: { x: 0, z: 0.66 }, yaw: FACING, approach: { x: 0, z: 0.76 } },
      { kind: "kicker", at: { x: 0, z: -0.66 }, yaw: 0, approach: { x: 0, z: -0.76 } },
    ],
  });
}

const BOOK_SLOTS = ["accent", "pot", "paper", "woodDark", "fabric"] as const;

/** Books on `rows` shelves; `readable` adds a place to stand and read. */
export function bookshelf({ rows = 4, readable = false }: { rows?: number; readable?: boolean } = {}): Furniture {
  const height = rows * 0.44 + 0.14;
  const books: Part[] = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: 9 }, (_, index) => {
      const tall = 0.24 + ((index * 7 + row * 5) % 4) * 0.025;
      return box(BOOK_SLOTS[(index + row * 2) % BOOK_SLOTS.length] ?? "paper", [0.07, tall, 0.2], [-0.46 + index * 0.105, 0.12 + row * 0.44 + tall / 2, 0.02]);
    }),
  ).flat();
  return furniture({
    parts: [
      ...[-0.62, 0.62].map((x) => box("wood", [0.05, height, 0.34], [x, height / 2, 0], { bevel: 0.01 })),
      box("woodDark", [1.2, height - 0.04, 0.03], [0, height / 2, -0.15]),
      ...Array.from({ length: rows + 1 }, (_, row) => box("wood", [1.24, 0.04, 0.32], [0, 0.1 + row * 0.44, 0], { bevel: 0.008 })),
      ...books,
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 1.32, depth: 0.4 }],
    stations: readable ? [{ kind: "shelf", at: { x: 0, z: 0.6 }, yaw: FACING, approach: { x: 0, z: 0.68 } }] : [],
  });
}

export function plant(height = 1): Furniture {
  const leaves: Part[] = Array.from({ length: 7 }, (_, index) => {
    const angle = (index / 7) * Math.PI * 2;
    const lean = index % 2 ? 0.55 : 0.32;
    return sphere(
      "leaf",
      [0.1, 0.36 * height, 0.05],
      [Math.sin(angle) * 0.17, 0.42 + 0.4 * height, Math.cos(angle) * 0.17],
      [Math.cos(angle) * lean, angle, -Math.sin(angle) * lean],
    );
  });
  return furniture({
    parts: [cylinder("pot", 0.2, 0.42, [0, 0.21, 0], 0.25), cylinder("woodDark", 0.22, 0.02, [0, 0.41, 0]), ...leaves, sphere("leaf", [0.12, 0.42 * height, 0.12], [0, 0.5 + 0.45 * height, 0])],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.5, depth: 0.5 }],
  });
}

/** A flat rug, walked over. */
export function rug(radius: number): Furniture {
  return furniture({ parts: [hexagon("rug", radius, 0.016, [0, 0.008, 0])] });
}
