/**
 * Furniture as data: simple solids with a material slot. Nothing here knows Three.js, so footprints and seats are
 * testable; the scene bakes all parts of one slot into a single mesh (ui/world/bake.ts).
 */
export const MATERIAL_SLOTS = ["floor", "rug", "wall", "trim", "glass", "wood", "woodDark", "metal", "dark", "fabric", "cushion", "leaf", "pot", "paper", "accent", "glow"] as const;
export type MaterialSlot = (typeof MATERIAL_SLOTS)[number];

export type Vec3 = readonly [number, number, number];

export interface Part {
  shape: "box" | "cylinder" | "sphere" | "hexagon";
  /** box: width, height, depth · cylinder and hexagon: bottom radius, height, top radius · sphere: radii. */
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
