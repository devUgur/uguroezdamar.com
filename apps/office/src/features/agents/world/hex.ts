import type { Vec2 } from "./geometry";

/**
 * The honeycomb the office is built on: pointy-top hexagons in axial coordinates (q, r). Every room fills one cell;
 * cells that touch share a doorway.
 */
export interface Hex {
  q: number;
  r: number;
}

/** Center to wall, and center to corner, of one room. */
export const APOTHEM = 3.8;
export const CIRCUMRADIUS = (APOTHEM * 2) / Math.sqrt(3);
/** Space between the walls of two rooms, bridged by the doorway. */
export const GAP = 0.36;
/** Distance between the centers of two rooms that touch. */
export const PITCH = APOTHEM * 2 + GAP;

/** The six directions, starting west and going clockwise as seen from above (-z is north). */
export const DIRECTIONS = {
  west: { q: -1, r: 0 },
  northWest: { q: 0, r: -1 },
  northEast: { q: 1, r: -1 },
  east: { q: 1, r: 0 },
  southEast: { q: 0, r: 1 },
  southWest: { q: -1, r: 1 },
} as const satisfies Record<string, Hex>;

export type Direction = keyof typeof DIRECTIONS;

export const hexKey = ({ q, r }: Hex): string => `${q},${r}`;

export function addHex(a: Hex, b: Hex): Hex {
  return { q: a.q + b.q, r: a.r + b.r };
}

export function neighbours(hex: Hex): Hex[] {
  return Object.values(DIRECTIONS).map((direction) => addHex(hex, direction));
}

export function hexCenter({ q, r }: Hex): Vec2 {
  return { x: PITCH * (q + r / 2), z: PITCH * (Math.sqrt(3) / 2) * r };
}

/** How far the point is inside the walls of the room around `center` (negative: outside). */
export function insideHex(point: Vec2, center: Vec2): number {
  const x = Math.abs(point.x - center.x);
  const z = Math.abs(point.z - center.z);
  return APOTHEM - Math.max(x, x / 2 + (z * Math.sqrt(3)) / 2);
}

/** Corners of a room in the world, for drawing. */
export function hexCorners(center: Vec2, radius = CIRCUMRADIUS): Vec2[] {
  return Array.from({ length: 6 }, (_, index) => {
    const angle = Math.PI / 6 + (index * Math.PI) / 3;
    return { x: center.x + radius * Math.cos(angle), z: center.z + radius * Math.sin(angle) };
  });
}

/** Yaw of a room whose back wall (its local -z) faces this direction. */
export function outwardYaw(direction: Vec2): number {
  return Math.atan2(-direction.x, -direction.z);
}
