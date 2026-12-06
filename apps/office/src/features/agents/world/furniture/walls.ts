import { box, cylinder, ring, sphere, type Part } from "../parts";

/**
 * Walls in their own frame: x along the wall, +z into the room, the wall's face at z = 0, its body behind. `low` always
 * stands; `high` is taken away while the wall is between the camera and its room, with everything that hangs on it.
 */
export interface WallParts {
  low: Part[];
  high: Part[];
}

/** What an outer wall is for. */
export type WallStyle = "window" | "gallery" | "board" | "projects" | "notes" | "brick" | "shelves";

export const WALL_HEIGHT = 2.5;
export const WALL_LOW = 0.3;
const THICKNESS = 0.16;
const WAINSCOT = 0.86;

function panels(width: number): Part[] {
  const count = Math.max(2, Math.round(width / 0.62));
  const step = width / count;
  return Array.from({ length: count }, (_, index) => box("trim", [step - 0.14, WAINSCOT - 0.34, 0.014], [(index - (count - 1) / 2) * step, WAINSCOT / 2 + 0.08, 0.006], { bevel: 0.006 }));
}

function shell(width: number, upper: Part["slot"] = "wallpaper"): WallParts {
  return {
    low: [box("panel", [width, WALL_LOW, THICKNESS], [0, WALL_LOW / 2, -THICKNESS / 2], { bevel: 0.012 }), box("trim", [width, 0.11, 0.03], [0, 0.055, 0.012])],
    high: [
      box("panel", [width, WAINSCOT - WALL_LOW, THICKNESS], [0, (WAINSCOT + WALL_LOW) / 2, -THICKNESS / 2]),
      ...panels(width - 0.16),
      box("wood", [width, 0.05, 0.06], [0, WAINSCOT, 0.01], { bevel: 0.012 }),
      box(upper, [width, WALL_HEIGHT - WAINSCOT, THICKNESS], [0, (WALL_HEIGHT + WAINSCOT) / 2, -THICKNESS / 2]),
      box("trim", [width, 0.1, 0.06], [0, WALL_HEIGHT - 0.05, 0.015], { bevel: 0.012 }),
      box("wood", [width + 0.02, 0.05, THICKNESS + 0.08], [0, WALL_HEIGHT + 0.025, -THICKNESS / 2], { bevel: 0.014 }),
    ],
  };
}

function frame(x: number, y: number, width: number, height: number, picture: Part[]): Part[] {
  return [box("woodDark", [width + 0.09, height + 0.09, 0.03], [x, y, 0.015], { bevel: 0.01 }), box("paper", [width, height, 0.01], [x, y, 0.03]), ...picture.map((part): Part => ({ ...part, at: [part.at[0] + x, part.at[1] + y, part.at[2] + 0.036] }))];
}

/** Small pictures: hills, a sun, a face, stripes. Nothing that claims to be a real photo. */
const PICTURES: Part[][] = [
  [box("cushion", [0.36, 0.26, 0.004], [0, 0, 0]), cylinder("leaf", 0.12, 0.006, [-0.08, -0.1, 0.002], 0.12, [Math.PI / 2, 0, 0]), cylinder("leafLight", 0.1, 0.006, [0.09, -0.1, 0.004], 0.1, [Math.PI / 2, 0, 0]), cylinder("sunny", 0.04, 0.006, [0.06, 0.06, 0.002], 0.04, [Math.PI / 2, 0, 0])],
  [box("accent", [0.2, 0.3, 0.004], [0, 0, 0]), cylinder("paper", 0.06, 0.006, [0, 0.04, 0.002], 0.06, [Math.PI / 2, 0, 0]), box("paper", [0.14, 0.08, 0.004], [0, -0.09, 0.004], { bevel: 0.002 })],
  [box("blossom", [0.1, 0.2, 0.004], [-0.1, 0, 0]), box("sunny", [0.1, 0.2, 0.004], [0, 0, 0]), box("leafLight", [0.1, 0.2, 0.004], [0.1, 0, 0])],
];

function picture(index: number): Part[] {
  return PICTURES[index % PICTURES.length] ?? [];
}

function curtain(x: number): Part[] {
  return Array.from({ length: 5 }, (_, fold) => cylinder("curtain", 0.055, 1.34, [x + (fold - 2) * 0.066, 1.52, 0.06 + (fold % 2) * 0.022], 0.045));
}

function windowWall(width: number): WallParts {
  const wall = shell(width);
  const [w, h, y] = [1.7, 1.12, 1.6];
  return {
    low: wall.low,
    high: [
      ...wall.high,
      box("wood", [w + 0.16, h + 0.16, 0.05], [0, y, 0.01], { bevel: 0.015 }),
      box("sky", [w, h, 0.02], [0, y, 0.032]),
      ...[-w / 6, w / 6].map((x) => box("wood", [0.045, h, 0.03], [x, y, 0.045])),
      box("wood", [w, 0.045, 0.03], [0, y + 0.18, 0.045]),
      box("wood", [w + 0.3, 0.05, 0.2], [0, y - h / 2 - 0.1, 0.08], { bevel: 0.016 }),
      // Outside the wall shows the same window.
      box("wood", [w + 0.16, h + 0.16, 0.04], [0, y, -THICKNESS - 0.01], { bevel: 0.015 }),
      box("sky", [w, h, 0.02], [0, y, -THICKNESS - 0.03]),
      cylinder("brass", 0.018, w + 0.95, [0, y + h / 2 + 0.16, 0.08], 0.018, [0, 0, Math.PI / 2]),
      ...curtain(-w / 2 - 0.22),
      ...curtain(w / 2 + 0.22),
      ...[-0.5, 0.45].flatMap((x, index) => [cylinder("pot", 0.06, 0.11, [x, y - h / 2 - 0.02, 0.11], 0.08), sphere(index ? "blossom" : "leafLight", [0.11, 0.1, 0.09], [x, y - h / 2 + 0.1, 0.11]), sphere("leaf", [0.1, 0.07, 0.08], [x + 0.05, y - h / 2 + 0.05, 0.12])]),
    ],
  };
}

function galleryWall(width: number): WallParts {
  const wall = shell(width);
  return {
    low: wall.low,
    high: [
      ...wall.high,
      ...frame(-0.95, 1.62, 0.42, 0.32, picture(0)),
      ...frame(-0.36, 1.78, 0.26, 0.36, picture(1)),
      ...frame(0.12, 1.58, 0.36, 0.26, picture(2)),
      ...frame(0.72, 1.7, 0.42, 0.32, picture(0)),
      ...frame(-0.4, 1.3, 0.34, 0.24, picture(2)),
      ...frame(0.62, 1.28, 0.26, 0.36, picture(1)),
      // A wall lamp between the pictures.
      cylinder("brass", 0.05, 0.03, [1.3, 1.6, 0.02], 0.05, [Math.PI / 2, 0, 0]),
      cylinder("warm", 0.1, 0.16, [1.3, 1.68, 0.12], 0.07),
    ],
  };
}

function boardWall(width: number): WallParts {
  const wall = shell(width, "plaster");
  return { low: wall.low, high: [...wall.high, box("woodDark", [3.3, 1.5, 0.05], [0, 1.62, 0.02], { bevel: 0.018 }), box("wood", [2.8, 0.04, 0.1], [0, 0.95, 0.06], { bevel: 0.012 }), ...[-0.3, 0, 0.3].map((x, index) => box((["accent", "blossom", "dark"] as const)[index] ?? "dark", [0.12, 0.025, 0.025], [x, 0.985, 0.07], { bevel: 0.008 }))] };
}

/** A framed panel under three lamps: on it hang the repositories (ui/world/fixtures/ProjectWall). */
function projectsWall(width: number): WallParts {
  const wall = shell(width, "plaster");
  return {
    low: wall.low,
    high: [
      ...wall.high,
      box("woodDark", [3.3, 1.5, 0.05], [0, 1.62, 0.02], { bevel: 0.018 }),
      ...[-0.9, 0, 0.9].flatMap((x) => [box("brass", [0.025, 0.025, 0.2], [x, 2.42, 0.1]), cylinder("warm", 0.07, 0.09, [x, 2.38, 0.2], 0.04)]),
    ],
  };
}

const NOTE_SLOTS = ["sunny", "blossom", "leafLight", "curtain", "paper"] as const;

function notesWall(width: number): WallParts {
  const wall = shell(width, "plaster");
  const notes = Array.from({ length: 24 }, (_, index) => {
    const x = ((index % 8) - 3.5) * 0.26 + (((index * 37) % 7) - 3) * 0.012;
    const y = 1.98 - Math.floor(index / 8) * 0.3 + (((index * 23) % 5) - 2) * 0.016;
    return box(NOTE_SLOTS[(index * 3 + Math.floor(index / 8)) % NOTE_SLOTS.length] ?? "paper", [0.17, 0.17, 0.008], [x, y, 0.034], { turn: [0, 0, (((index * 13) % 9) - 4) * 0.025] });
  });
  return { low: wall.low, high: [...wall.high, box("wood", [2.5, 1.14, 0.03], [0, 1.68, 0.012], { bevel: 0.012 }), box("woodLight", [2.38, 1.02, 0.01], [0, 1.68, 0.026]), ...notes.filter((_, index) => index % 11 !== 7)] };
}

function brickWall(width: number): WallParts {
  const wall = shell(width, "brick");
  const rows = 8;
  const bricks = Array.from({ length: rows * 7 }, (_, index) => {
    const row = Math.floor(index / 7);
    const x = ((index % 7) - 3) * 0.56 + (row % 2) * 0.28 - 0.14;
    return box(index % 5 ? "brick" : "pot", [0.5, 0.15, 0.02], [x, WAINSCOT + 0.14 + row * 0.19, 0.008], { bevel: 0.006 });
  }).filter((part) => Math.abs(part.at[0]) < width / 2 - 0.3);
  const lights = Array.from({ length: 13 }, (_, index) => sphere("warm", [0.035, 0.045, 0.035], [(index - 6) * (width / 14), 2.22 - Math.cos((index - 6) * 0.5) * 0.06 - 0.02, 0.07]));
  return { low: wall.low, high: [...wall.high, ...bricks, ...lights] };
}

function shelvesWall(width: number): WallParts {
  const wall = shell(width);
  const things: Part[] = [1.3, 1.78].flatMap((y, row) => [
    box("wood", [1.9, 0.045, 0.24], [0, y, 0.12], { bevel: 0.012 }),
    ...[-0.7, 0.7].map((x) => box("brass", [0.02, 0.12, 0.2], [x, y - 0.07, 0.1])),
    ...Array.from({ length: 7 }, (_, index): Part => {
      const x = (index - 3) * 0.26;
      if ((index + row) % 3 === 0) return cylinder("pot", 0.06, 0.13, [x, y + 0.09, 0.12], 0.075);
      if ((index + row) % 3 === 1) return box((["accent", "paper", "blossom"] as const)[index % 3] ?? "paper", [0.16, 0.2, 0.14], [x, y + 0.12, 0.12], { bevel: 0.012 });
      return sphere("brass", [0.06, 0.08, 0.06], [x, y + 0.1, 0.12]);
    }),
    ...[0, 1, 2].filter((index) => (index * 3 + row) % 2 === 0).map((index) => sphere("leafLight", [0.12, 0.1, 0.1], [(index - 1) * 0.78, y + 0.22, 0.13])),
  ]);
  return { low: wall.low, high: [...wall.high, ...things, ring("wood", 0.19, 0.025, [1.35, 1.75, 0.03]), cylinder("paper", 0.18, 0.02, [1.35, 1.75, 0.02], 0.18, [Math.PI / 2, 0, 0]), box("dark", [0.015, 0.11, 0.01], [1.35, 1.8, 0.036]), box("dark", [0.08, 0.015, 0.01], [1.385, 1.75, 0.036])] };
}

const BUILD: Record<WallStyle, (width: number) => WallParts> = { window: windowWall, gallery: galleryWall, board: boardWall, projects: projectsWall, notes: notesWall, brick: brickWall, shelves: shelvesWall };

export function outerWall(style: WallStyle, width: number): WallParts {
  return BUILD[style](width);
}

const DOOR_HEIGHT = 1.98;

/** Between two rooms: a low panelled wall with glass above, and a wooden portal in the middle. Same from both sides. */
export function partition(length: number, doorWidth: number): WallParts {
  const side = (length - doorWidth) / 2;
  const sill = 0.61;
  const glassHeight = DOOR_HEIGHT - sill;
  const ends = [-1, 1].map((end) => ({ x: (end * (length - side)) / 2, post: end * (doorWidth / 2 + 0.05) }));
  return {
    // Set back from the portal and the post, so no two faces lie in one plane.
    low: ends.flatMap(({ x, post: at }): Part[] => [
      box("panel", [side - 0.12, 0.56, 0.1], [x, 0.28, 0]),
      ...[-1, 1].map((face) => box("trim", [side - 0.32, 0.3, 0.012], [x, 0.3, face * 0.054])),
      box("wood", [side - 0.12, 0.05, 0.16], [x, 0.585, 0], { bevel: 0.014 }),
      box("wood", [0.1, sill + 0.02, 0.15], [at, (sill + 0.02) / 2, 0], { bevel: 0.02 }),
    ]),
    high: [
      ...ends.flatMap(({ x, post: at }): Part[] => [
        box("glass", [side - 0.14, glassHeight, 0.016], [x, sill + glassHeight / 2, 0]),
        box("wood", [0.045, glassHeight, 0.05], [x, sill + glassHeight / 2, 0]),
        box("wood", [side, 0.06, 0.09], [x, DOOR_HEIGHT + 0.01, 0], { bevel: 0.012 }),
        box("wood", [0.096, glassHeight, 0.146], [at, sill + glassHeight / 2, 0], { bevel: 0.02 }),
      ]),
      box("wood", [doorWidth + 0.3, 0.13, 0.18], [0, DOOR_HEIGHT + 0.045, 0], { bevel: 0.025 }),
    ],
  };
}

/** Where walls meet. */
export function post(height: number): Part[] {
  return [cylinder("woodDark", 0.1, height, [0, height / 2, 0], 0.095), cylinder("wood", 0.13, 0.12, [0, 0.06, 0]), sphere("wood", [0.12, 0.1, 0.12], [0, height + 0.03, 0])];
}
