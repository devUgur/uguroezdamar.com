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

/** Parts that move or change; each kind has one component in the scene (ui/world/fixtures). */
export type FixtureKind = "laptop" | "board" | "projects" | "rack" | "socket" | "binder" | "core" | "coffee" | "cat" | "fire" | "sign";

export interface FixtureSpec {
  kind: FixtureKind;
  at: Vec2;
  y: number;
  yaw?: number;
}

/** A pool of warm light on the floor below a lamp. */
export interface Glow {
  at: Vec2;
  radius: number;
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
  glows: Glow[];
}

export function furniture(piece: Partial<Furniture>): Furniture {
  return { parts: [], footprints: [], stations: [], fixtures: [], glows: [], ...piece };
}

/** Looking along -z, towards the furniture. */
export const FACING = Math.PI;

/** Heights that fit the figures (ui/world/figure/body.ts): a seat is as high as their shins. */
export const CHAIR_SEAT = 0.36;
export const SOFA_SEAT = 0.32;
export const DESK_HEIGHT = 0.64;
export const COUNTER_HEIGHT = 0.82;
