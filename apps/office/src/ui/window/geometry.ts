/** Where a window lies on the stage: pixels from the stage's top left corner. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Size {
  w: number;
  h: number;
  /** The stage's distance to every edge and where a menu begins below the bar (`--stage-edge`, `--stage-top`). */
  edge?: number;
  top?: number;
}

/** How a window fills the stage: as one placed it, the whole stage, or one half of it. */
export const MODES = ["normal", "max", "left", "right"] as const;
export type Mode = (typeof MODES)[number];

/** An edge or a corner one drags to resize. */
export const EDGES = ["n", "s", "e", "w", "ne", "nw", "se", "sw"] as const;
export type Edge = (typeof EDGES)[number];

/** Smaller than this a window is no use; on a smaller stage it fills the stage. */
export const MIN: Size = { w: 380, h: 280 };
/** Below the bar of the office, which lies over the top of the stage: `--stage-top` in globals.css at the normal text size. */
export const TOP = 68;
/** The distance to the other edges, and between two halves: `--stage-edge`. */
export const GAP = 12;
/** How close the pointer comes to an edge of the stage before the window snaps to it. */
const SNAP = 18;
/** Every further window opens a step lower and to the right, so none hides another completely. */
const CASCADE = 28;

/** The part of the stage windows may use. */
export function workArea(stage: Size): Rect {
  const edge = stage.edge ?? GAP;
  const top = stage.top ?? TOP;
  return { x: edge, y: top, w: Math.max(0, stage.w - 2 * edge), h: Math.max(0, stage.h - top - edge) };
}

/** Between lo and hi; when there is no room between them, lo. */
function clamp(value: number, lo: number, hi: number): number {
  return Math.min(Math.max(value, lo), Math.max(lo, hi));
}

/** Inside the work area, never smaller than MIN where there is room for it, never larger than the area. */
export function clampRect(rect: Rect, stage: Size): Rect {
  const area = workArea(stage);
  const w = Math.round(clamp(rect.w, Math.min(MIN.w, area.w), area.w));
  const h = Math.round(clamp(rect.h, Math.min(MIN.h, area.h), area.h));
  return {
    x: Math.round(clamp(rect.x, area.x, area.x + area.w - w)),
    y: Math.round(clamp(rect.y, area.y, area.y + area.h - h)),
    w,
    h,
  };
}

/**
 * Where a window lies until one moves it: below the bar, with the stage's distance to every edge, and where the stage is
 * larger than reads well, that size in the middle. `order` moves it down the cascade.
 */
export function defaultRect(stage: Size, order = 0): Rect {
  const area = workArea(stage);
  const w = Math.min(1024, area.w);
  const h = Math.min(stage.w >= 672 ? 592 : Number.POSITIVE_INFINITY, area.h);
  const step = CASCADE * order;
  return clampRect({ x: area.x + (area.w - w) / 2 + step, y: area.y + (area.h - h) / 2 + step, w, h }, stage);
}

/** The rectangle of a mode; `normal` is the one the window had before. */
export function modeRect(mode: Mode, normal: Rect, stage: Size): Rect {
  const area = workArea(stage);
  const half = Math.floor((area.w - (stage.edge ?? GAP)) / 2);
  if (mode === "max") return area;
  if (mode === "left") return { ...area, w: half };
  if (mode === "right") return { ...area, x: area.x + area.w - half, w: half };
  return clampRect(normal, stage);
}

/** The rectangle after dragging an edge or a corner by dx, dy; the opposite side stays where it is. */
export function resizeRect(start: Rect, edge: Edge, dx: number, dy: number, stage: Size): Rect {
  const area = workArea(stage);
  let { x, y, w, h } = start;
  if (edge.includes("e")) w = clamp(start.w + dx, MIN.w, area.x + area.w - start.x);
  if (edge.includes("w")) {
    const right = start.x + start.w;
    x = clamp(start.x + dx, area.x, right - MIN.w);
    w = right - x;
  }
  if (edge.includes("s")) h = clamp(start.h + dy, MIN.h, area.y + area.h - start.y);
  if (edge.includes("n")) {
    const bottom = start.y + start.h;
    y = clamp(start.y + dy, area.y, bottom - MIN.h);
    h = bottom - y;
  }
  return clampRect({ x, y, w, h }, stage);
}

/** Where a window snaps when it is let go with the pointer here: at the top it fills the stage, at a side one half. */
export function snapZone(pointer: { x: number; y: number }, stage: Size): Exclude<Mode, "normal"> | null {
  if (pointer.y <= workArea(stage).y - (stage.edge ?? GAP)) return "max";
  if (pointer.x <= SNAP) return "left";
  if (pointer.x >= stage.w - SNAP) return "right";
  return null;
}

/**
 * A window that filled the stage or a half and is dragged away gets its own size back, and stays under the pointer
 * at the same share of its width: grabbed at the middle of the bar, it hangs at the middle.
 */
export function unsnapped(normal: Rect, current: Rect, pointer: { x: number; y: number }, stage: Size): Rect {
  const share = current.w ? (pointer.x - current.x) / current.w : 0.5;
  return clampRect({ ...normal, x: pointer.x - normal.w * share, y: current.y }, stage);
}

/** A window drawn in the middle of the work area, at its own size. */
export function centered(rect: Rect, stage: Size): Rect {
  const area = workArea(stage);
  return clampRect({ ...rect, x: area.x + (area.w - rect.w) / 2, y: area.y + (area.h - rect.h) / 2 }, stage);
}
