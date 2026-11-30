import type { Vec2 } from "../geometry";
import type { Part } from "../parts";

/** What a figure can do at a place. The kind decides the posture; only "desk" means work. */
export type StationKind = "desk" | "meeting" | "coffee" | "sofa" | "bar" | "kicker" | "shelf";

export interface StationSpec {
  kind: StationKind;
  /** Where the figure stands or sits, and where it looks (yaw in the furniture's frame). */
  at: Vec2;
  yaw: number;
  /** Free floor from which the figure steps onto its place. */
  approach: Vec2;
  /** Height of the seat; absent: the figure stands. */
  seat?: number;
}

/** Floor the furniture takes: figures walk around it. */
export interface Footprint {
  at: Vec2;
  width: number;
  depth: number;
  yaw?: number;
}

/** Parts that move or light up; each kind has one component in the scene (ui/world/fixtures). */
export type FixtureKind = "laptop" | "board" | "rack" | "coffee" | "hologram" | "lamp";

export interface FixtureSpec {
  kind: FixtureKind;
  at: Vec2;
  y: number;
  yaw?: number;
}

/**
 * One piece of furniture in its own frame: its user is on the +z side and looks along -z. Everything the world needs
 * to know about it is here: how it looks, where one cannot walk, what one can do with it.
 */
export interface Furniture {
  parts: Part[];
  footprints: Footprint[];
  stations: StationSpec[];
  fixtures: FixtureSpec[];
}

export function furniture(piece: Partial<Furniture>): Furniture {
  return { parts: [], footprints: [], stations: [], fixtures: [], ...piece };
}

/** Looking along -z, towards the furniture. */
export const FACING = Math.PI;
