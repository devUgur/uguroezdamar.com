import { Vector3 } from "three";
import type { Floorplan } from "../../world/floorplan";

/** From the office to the camera, as angles. */
export const AZIMUTH = 0.22;
export const POLAR = 0.86;
/** An office is never seen from closer than this. */
const NEAREST = 11;

/** What lies over the picture, in pixels: the camera centers on what is left of it. */
export interface Insets {
  top: number;
  left: number;
  right: number;
}

export const NO_INSETS: Insets = { top: 0, left: 0, right: 0 };

/** How far away the camera must be so that the whole honeycomb is in the part of the picture nothing lies over. */
export function overviewDistance(plan: Floorplan, center: Vector3, fov: number, size: { width: number; height: number }, insets: Insets): number {
  const view = new Vector3().setFromSphericalCoords(1, POLAR, AZIMUTH);
  const right = new Vector3(0, 1, 0).cross(view).normalize();
  const up = view.clone().cross(right);
  const tan = Math.tan((fov * Math.PI) / 360) / Math.max(1, size.height);
  const tanUp = tan * Math.max(160, size.height - insets.top);
  const tanSide = tan * Math.max(160, size.width - insets.left - insets.right);
  return (
    plan.walls
      .flatMap(({ from }) => [0, 2.4].map((height) => new Vector3(from.x, height, from.z).sub(center)))
      .reduce((needed, offset) => Math.max(needed, Math.abs(offset.dot(right)) / tanSide + offset.dot(view), Math.abs(offset.dot(up)) / tanUp + offset.dot(view)), NEAREST) * 1.05
  );
}

/** Part of the way to the target; the last half pixel at once, so a picture at rest stops changing. */
export function near(from: number, to: number, share: number): number {
  return Math.abs(to - from) < 0.5 ? to : from + (to - from) * share;
}

/** The same direction as `to`, as the turn from `from` that takes the shorter way round. */
export function shortestTurn(from: number, to: number): number {
  const turn = (to - from) % (2 * Math.PI);
  return from + (turn > Math.PI ? turn - 2 * Math.PI : turn < -Math.PI ? turn + 2 * Math.PI : turn);
}

/** How far beside the line of sight the camera stands when it looks somebody in the face. */
const BESIDE = 0.5;

/**
 * On which side of the line of sight a face is seen in three quarters: the one that is the shorter way from where the
 * camera is now.
 */
export function faceSide(yaw: number, azimuth: number): number {
  const way = (side: number) => Math.abs(shortestTurn(azimuth, yaw + side) - azimuth);
  return way(-BESIDE) < way(BESIDE) ? -BESIDE : BESIDE;
}
