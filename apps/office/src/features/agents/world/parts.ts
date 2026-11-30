/**
 * Furniture and walls as data: simple solids with a material slot. Nothing here knows Three.js, so footprints and
 * seats are testable; the scene bakes everything that never moves into a few meshes (ui/world/bake.ts).
 */
export const MATERIAL_SLOTS = [
  "rug",
  "rugDark",
  "plaster",
  "wallpaper",
  "panel",
  "trim",
  "glass",
  "sky",
  "wood",
  "woodDark",
  "woodLight",
  "metal",
  "brass",
  "dark",
  "fabric",
  "cushion",
  "curtain",
  "leaf",
  "leafLight",
  "blossom",
  "sunny",
  "pot",
  "soil",
  "paper",
  "accent",
  "brick",
  "screen",
  "warm",
  "ember",
  "fur",
] as const;
export type MaterialSlot = (typeof MATERIAL_SLOTS)[number];

export type Vec3 = readonly [number, number, number];

export interface Part {
  shape: "box" | "cylinder" | "sphere" | "hexagon" | "ring";
  /** box: width, height, depth · cylinder and hexagon: bottom radius, height, top radius · sphere: radii · ring: radius, tube, depth factor. */
  size: Vec3;
  at: Vec3;
  /** Euler angles in radians (XYZ). */
  turn?: Vec3;
  slot: MaterialSlot;
  /** Edge radius of a box. */
  bevel?: number;
}

export function box(slot: MaterialSlot, size: Vec3, at: Vec3, options: { turn?: Vec3; bevel?: number } = {}): Part {
  return { shape: "box", slot, size, at, ...options };
}

export function cylinder(slot: MaterialSlot, radius: number, height: number, at: Vec3, topRadius = radius, turn?: Vec3): Part {
  return { shape: "cylinder", slot, size: [radius, height, topRadius], at, turn };
}

export function sphere(slot: MaterialSlot, size: Vec3, at: Vec3, turn?: Vec3): Part {
  return { shape: "sphere", slot, size, at, turn };
}

export function hexagon(slot: MaterialSlot, radius: number, height: number, at: Vec3, topRadius = radius): Part {
  return { shape: "hexagon", slot, size: [radius, height, topRadius], at };
}

export function ring(slot: MaterialSlot, radius: number, tube: number, at: Vec3, turn?: Vec3): Part {
  return { shape: "ring", slot, size: [radius, tube, 1], at, turn };
}

/** The same parts somewhere else in their frame (turned only around the vertical). */
export function moved(parts: readonly Part[], x: number, y: number, z: number): Part[] {
  return parts.map((part) => ({ ...part, at: [part.at[0] + x, part.at[1] + y, part.at[2] + z] }));
}
