import { box, cylinder, ring, sphere, type Part } from "../parts";
import { COUNTER_HEIGHT, FACING, furniture, SOFA_SEAT, type Furniture } from "./furniture";

/** Its back is at -z: whoever sits looks into the room (+z). */
export function sofa(seats = 3): Furniture {
  const width = seats * 0.68 + 0.4;
  const xs = Array.from({ length: seats }, (_, index) => (index - (seats - 1) / 2) * 0.68);
  return furniture({
    parts: [
      box("fabric", [width, 0.22, 0.84], [0, 0.17, 0], { bevel: 0.08 }),
      box("fabric", [width, 0.5, 0.26], [0, 0.42, -0.32], { bevel: 0.11 }),
      ...[-1, 1].map((side) => box("fabric", [0.22, 0.38, 0.84], [side * (width / 2 - 0.11), 0.3, 0], { bevel: 0.1 })),
      ...xs.map((x) => box("cushion", [0.64, 0.15, 0.6], [x, SOFA_SEAT - 0.07, 0.1], { bevel: 0.06 })),
      ...xs.map((x) => box("cushion", [0.6, 0.3, 0.16], [x, SOFA_SEAT + 0.17, -0.2], { bevel: 0.07, turn: [-0.18, 0, 0] })),
      box("blossom", [0.3, 0.3, 0.12], [-width / 2 + 0.36, 0.5, -0.04], { bevel: 0.055, turn: [-0.35, 0.5, 0.15] }),
      box("sunny", [0.28, 0.28, 0.12], [width / 2 - 0.36, 0.49, -0.04], { bevel: 0.055, turn: [-0.35, -0.5, -0.1] }),
      // A throw over the armrest.
      box("rugDark", [0.26, 0.03, 0.5], [width / 2 - 0.11, 0.5, 0.08], { bevel: 0.012 }),
      box("rugDark", [0.03, 0.26, 0.5], [width / 2 + 0.005, 0.38, 0.08], { bevel: 0.012 }),
      ...[-1, 1].flatMap((x) => [-0.32, 0.32].map((z) => cylinder("woodDark", 0.025, 0.08, [x * (width / 2 - 0.14), 0.04, z], 0.04))),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width, depth: 0.84 }],
    stations: xs.map((x) => ({ kind: "sofa" as const, at: { x, z: 0.12 }, yaw: 0, approach: { x, z: 0.76 }, seat: SOFA_SEAT })),
  });
}

export function armchair(): Furniture {
  return furniture({
    parts: [
      box("cushion", [0.8, 0.2, 0.74], [0, 0.18, 0], { bevel: 0.08 }),
      box("cushion", [0.8, 0.52, 0.24], [0, 0.46, -0.26], { bevel: 0.11 }),
      ...[-1, 1].map((side) => box("cushion", [0.18, 0.34, 0.7], [side * 0.32, 0.32, 0], { bevel: 0.085 })),
      box("fabric", [0.5, 0.14, 0.52], [0, SOFA_SEAT - 0.06, 0.06], { bevel: 0.055 }),
      box("accent", [0.3, 0.26, 0.11], [0.05, 0.47, -0.1], { bevel: 0.05, turn: [-0.3, 0.2, 0.1] }),
      ...[-1, 1].flatMap((x) => [-0.28, 0.28].map((z) => cylinder("woodDark", 0.025, 0.08, [x * 0.3, 0.04, z], 0.035))),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.84, depth: 0.78 }],
    stations: [{ kind: "sofa", at: { x: 0, z: 0.08 }, yaw: 0, approach: { x: 0, z: 0.72 }, seat: SOFA_SEAT }],
  });
}

/** An armchair nobody is sent to: for rooms where sitting means work. */
export function guestChair(): Furniture {
  return { ...armchair(), stations: [] };
}

export function coffeeTable(): Furniture {
  return furniture({
    parts: [
      cylinder("wood", 0.42, 0.05, [0, 0.28, 0]),
      ...[0, 1, 2].map((leg) => cylinder("woodDark", 0.022, 0.27, [Math.sin(leg * 2.09) * 0.28, 0.135, Math.cos(leg * 2.09) * 0.28], 0.03)),
      box("paper", [0.22, 0.02, 0.28], [0.1, 0.315, 0.04], { turn: [0, 0.5, 0] }),
      box("accent", [0.2, 0.025, 0.25], [0.1, 0.338, 0.04], { turn: [0, 0.2, 0], bevel: 0.006 }),
      cylinder("blossom", 0.04, 0.08, [-0.18, 0.345, -0.08], 0.05),
      cylinder("pot", 0.06, 0.06, [-0.06, 0.335, 0.2], 0.075),
      ...[0, 1, 2].map((ball) => sphere("sunny", [0.03, 0.03, 0.03], [-0.06 + Math.sin(ball * 2.1) * 0.03, 0.38, 0.2 + Math.cos(ball * 2.1) * 0.03])),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.6, depth: 0.6 }],
  });
}

/** The kitchenette: counter with coffee machine, sink side and a fridge at one end. Two can wait for their coffee. */
export function coffeeBar(): Furniture {
  const top = COUNTER_HEIGHT;
  return furniture({
    parts: [
      box("woodLight", [2.1, top - 0.08, 0.54], [0, (top - 0.08) / 2 + 0.04, 0], { bevel: 0.02 }),
      box("wood", [2.2, 0.06, 0.62], [0, top, 0], { bevel: 0.022 }),
      box("woodDark", [2.06, 0.08, 0.48], [0, 0.04, 0]),
      ...[-0.7, 0, 0.7].flatMap((x) => [box("accent", [0.62, 0.56, 0.02], [x, 0.4, 0.272], { bevel: 0.014 }), sphere("brass", [0.02, 0.02, 0.02], [x + 0.22, 0.56, 0.292])]),
      ...[0.18, 0.32, 0.46].map((x, index) => cylinder(index === 1 ? "blossom" : "paper", 0.04, 0.085, [x, top + 0.073, 0.08], 0.05)),
      // A cake under glass, fruit and a jar of cookies.
      cylinder("paper", 0.16, 0.015, [0.74, top + 0.04, 0.02]),
      cylinder("pot", 0.12, 0.08, [0.74, top + 0.088, 0.02]),
      cylinder("paper", 0.122, 0.02, [0.74, top + 0.135, 0.02]),
      ...[0, 1, 2, 3, 4].map((berry) => sphere("blossom", [0.02, 0.02, 0.02], [0.74 + Math.sin(berry * 1.26) * 0.08, top + 0.155, 0.02 + Math.cos(berry * 1.26) * 0.08])),
      cylinder("glass", 0.07, 0.18, [-0.2, top + 0.12, -0.12]),
      cylinder("woodLight", 0.06, 0.1, [-0.2, top + 0.085, -0.12]),
      cylinder("brass", 0.072, 0.02, [-0.2, top + 0.22, -0.12]),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 2.3, depth: 0.66 }],
    stations: [-0.62, 0.3].map((x) => ({ kind: "coffee" as const, at: { x, z: 0.6 }, yaw: FACING, approach: { x, z: 0.7 } })),
    fixtures: [{ kind: "coffee", at: { x: -0.62, z: -0.02 }, y: top + 0.03 }],
  });
}

export function fridge(): Furniture {
  return furniture({
    parts: [
      box("cushion", [0.66, 1.42, 0.6], [0, 0.75, 0], { bevel: 0.09 }),
      box("metal", [0.64, 0.015, 0.02], [0, 1.02, 0.295]),
      ...[1.14, 0.8].map((y) => box("brass", [0.03, 0.2, 0.04], [-0.24, y, 0.32], { bevel: 0.012 })),
      box("paper", [0.14, 0.18, 0.006], [0.08, 1.2, 0.302], { turn: [0, 0, 0.08] }),
      box("blossom", [0.1, 0.1, 0.006], [0.12, 0.78, 0.302], { turn: [0, 0, -0.1] }),
      box("sunny", [0.1, 0.1, 0.006], [-0.04, 0.7, 0.302], { turn: [0, 0, 0.1] }),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.7, depth: 0.66 }],
  });
}

/** A high table: whoever stands here with somebody else talks. */
export function barTable(places = 3, firstAngle = 0): Furniture {
  return furniture({
    parts: [
      cylinder("wood", 0.36, 0.05, [0, 0.88, 0]),
      cylinder("woodDark", 0.04, 0.86, [0, 0.44, 0]),
      cylinder("woodDark", 0.24, 0.04, [0, 0.02, 0], 0.2),
      cylinder("pot", 0.045, 0.1, [0.06, 0.955, -0.06], 0.055),
      ...[0, 1, 2, 3, 4].map((leaf) => sphere("leafLight", [0.03, 0.07, 0.03], [0.06 + Math.sin(leaf * 1.26) * 0.04, 1.05, -0.06 + Math.cos(leaf * 1.26) * 0.04])),
      cylinder("warm", 0.03, 0.06, [-0.1, 0.935, 0.08]),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.5, depth: 0.5 }],
    stations: Array.from({ length: places }, (_, index) => {
      const angle = firstAngle + (index - (places - 1) / 2) * 1.5;
      const x = Math.sin(angle);
      const z = Math.cos(angle);
      return { kind: "bar" as const, at: { x: x * 0.64, z: z * 0.64 }, yaw: angle + Math.PI, approach: { x: x * 0.78, z: z * 0.78 } };
    }),
  });
}

/** Table football for two; alone one only waits for the other. */
export function kicker(): Furniture {
  const rods: Part[] = [-0.42, -0.14, 0.14, 0.42].flatMap((x, index) => [
    cylinder("metal", 0.015, 1.06, [x, 0.79, 0], 0.015, [Math.PI / 2, 0, 0]),
    ...[-0.5, 0.5].map((z) => cylinder("dark", 0.028, 0.08, [x, 0.79, z], 0.028, [Math.PI / 2, 0, 0])),
    ...[-0.18, 0, 0.18].map((z) => box(index % 2 ? "accent" : "paper", [0.05, 0.12, 0.05], [x, 0.75, z], { bevel: 0.015 })),
  ]);
  return furniture({
    parts: [
      box("wood", [1.3, 0.28, 0.72], [0, 0.65, 0], { bevel: 0.03 }),
      box("leafLight", [1.14, 0.02, 0.56], [0, 0.785, 0]),
      ...rods,
      ...[-1, 1].flatMap((x) => [-0.28, 0.28].map((z) => box("woodDark", [0.09, 0.54, 0.09], [x * 0.54, 0.27, z], { bevel: 0.02 }))),
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 1.34, depth: 0.8 }],
    stations: [
      { kind: "kicker", at: { x: 0, z: 0.66 }, yaw: FACING, approach: { x: 0, z: 0.78 } },
      { kind: "kicker", at: { x: 0, z: -0.66 }, yaw: 0, approach: { x: 0, z: -0.78 } },
    ],
  });
}

const BOOK_SLOTS = ["accent", "pot", "paper", "woodDark", "fabric", "blossom", "leaf"] as const;

/** Books on `rows` shelves, with a few things between them; `readable` adds a place to stand and read. */
export function bookshelf({ rows = 4, readable = false }: { rows?: number; readable?: boolean } = {}): Furniture {
  const height = rows * 0.42 + 0.14;
  const books: Part[] = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: 9 }, (_, index): Part[] => {
      const x = -0.46 + index * 0.105;
      const y = 0.12 + row * 0.42;
      if ((index + row * 4) % 9 > 6) {
        // Gaps between the books hold small things.
        return index === 8 || (index + row) % 2 ? [cylinder("pot", 0.045, 0.08, [x, y + 0.04, 0.03], 0.055), sphere("leafLight", [0.07, 0.08, 0.07], [x, y + 0.14, 0.03])] : [sphere("brass", [0.05, 0.07, 0.05], [x, y + 0.07, 0.03])];
      }
      const tall = 0.22 + ((index * 7 + row * 5) % 4) * 0.025;
      return [box(BOOK_SLOTS[(index * 3 + row * 2) % BOOK_SLOTS.length] ?? "paper", [0.075, tall, 0.2], [x, y + tall / 2, 0.02])];
    }).flat(),
  ).flat();
  return furniture({
    parts: [
      ...[-0.62, 0.62].map((x) => box("wood", [0.055, height, 0.34], [x, height / 2, 0], { bevel: 0.014 })),
      box("woodDark", [1.2, height - 0.04, 0.03], [0, height / 2, -0.15]),
      ...Array.from({ length: rows + 1 }, (_, row) => box("wood", [1.24, 0.04, 0.32], [0, 0.1 + row * 0.42, 0])),
      ...books,
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 1.32, depth: 0.4 }],
    stations: readable ? [{ kind: "shelf", at: { x: 0, z: 0.6 }, yaw: FACING, approach: { x: 0, z: 0.68 } }] : [],
  });
}

/** A large plant with round leaves. */
export function plant(height = 1): Furniture {
  const leaves: Part[] = Array.from({ length: 9 }, (_, index) => {
    const angle = index * 2.4;
    const reach = 0.1 + (index % 3) * 0.07;
    const y = 0.5 + (index / 9) * 0.7 * height;
    return sphere(index % 3 ? "leaf" : "leafLight", [0.17, 0.05, 0.13], [Math.sin(angle) * reach * 1.5, y, Math.cos(angle) * reach * 1.5], [0.5 * Math.cos(angle), angle, -0.5 * Math.sin(angle)]);
  });
  return furniture({
    parts: [
      cylinder("pot", 0.17, 0.32, [0, 0.16, 0], 0.23),
      cylinder("pot", 0.245, 0.05, [0, 0.33, 0]),
      cylinder("soil", 0.21, 0.02, [0, 0.35, 0]),
      cylinder("woodDark", 0.025, 0.7 * height, [0, 0.35 + 0.35 * height, 0], 0.015),
      ...leaves,
    ],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.46, depth: 0.46 }],
  });
}

/** A floor lamp with a fabric shade and its pool of light. */
export function floorLamp(): Furniture {
  return furniture({
    parts: [cylinder("woodDark", 0.15, 0.03, [0, 0.015, 0]), cylinder("brass", 0.016, 1.3, [0, 0.66, 0]), cylinder("warm", 0.2, 0.26, [0, 1.36, 0], 0.13)],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.3, depth: 0.3 }],
    glows: [{ at: { x: 0, z: 0 }, radius: 1.7 }],
  });
}

/** A soft seat on the floor, only to look at. */
export function beanbag(): Furniture {
  return furniture({
    parts: [sphere("cushion", [0.36, 0.2, 0.36], [0, 0.18, 0]), sphere("cushion", [0.26, 0.24, 0.16], [0, 0.34, -0.2], [-0.4, 0, 0])],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.6, depth: 0.6 }],
  });
}

/** Where the office cat sleeps. */
export function catBasket(): Furniture {
  return furniture({
    parts: [cylinder("woodLight", 0.27, 0.1, [0, 0.06, 0], 0.32), ring("wood", 0.3, 0.045, [0, 0.12, 0], [Math.PI / 2, 0, 0]), cylinder("blossom", 0.26, 0.03, [0, 0.11, 0])],
    footprints: [{ at: { x: 0, z: 0 }, width: 0.62, depth: 0.62 }],
    fixtures: [{ kind: "cat", at: { x: 0, z: 0 }, y: 0.12 }],
  });
}

/** A fireplace at the wall: the warm heart of the lounge. */
export function fireplace(): Furniture {
  return furniture({
    parts: [
      ...[-0.46, 0.46].map((x) => box("brick", [0.26, 0.86, 0.36], [x, 0.43, 0], { bevel: 0.02 })),
      box("brick", [1.18, 0.2, 0.36], [0, 0.92, 0], { bevel: 0.02 }),
      box("wood", [1.36, 0.07, 0.44], [0, 1.06, 0], { bevel: 0.02 }),
      box("dark", [0.68, 0.84, 0.06], [0, 0.42, -0.14]),
      box("brick", [1.18, 0.05, 0.6], [0, 0.025, 0.1], { bevel: 0.015 }),
      ...[-0.1, 0.1].map((z, index) => cylinder("woodDark", 0.05, 0.42, [0, 0.1, z - 0.02], 0.05, [0, 0.3 - index * 0.6, Math.PI / 2])),
      // On the mantel: candles, a clock, a picture.
      ...[-0.5, -0.4].map((x, index) => cylinder("warm", 0.025, 0.14 + index * 0.05, [x, 1.17 + index * 0.025, 0])),
      cylinder("brass", 0.11, 0.05, [0.1, 1.2, 0], 0.11, [Math.PI / 2, 0, 0]),
      cylinder("paper", 0.09, 0.055, [0.1, 1.2, 0], 0.09, [Math.PI / 2, 0, 0]),
      cylinder("pot", 0.06, 0.12, [0.48, 1.16, 0], 0.07),
      sphere("leaf", [0.12, 0.1, 0.1], [0.48, 1.28, 0]),
    ],
    footprints: [{ at: { x: 0, z: 0.06 }, width: 1.3, depth: 0.56 }],
    fixtures: [{ kind: "fire", at: { x: 0, z: 0.02 }, y: 0.12 }],
    glows: [{ at: { x: 0, z: 0.7 }, radius: 1.9 }],
  });
}

/** A round rug in three bands, walked over. */
export function rug(radius: number): Furniture {
  return furniture({
    parts: [cylinder("rugDark", radius, 0.012, [0, 0.006, 0]), cylinder("rug", radius * 0.9, 0.016, [0, 0.008, 0]), cylinder("rugDark", radius * 0.62, 0.018, [0, 0.009, 0]), cylinder("rug", radius * 0.55, 0.02, [0, 0.01, 0])],
  });
}
