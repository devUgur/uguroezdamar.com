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
  right: number;
}

/** How far away the camera must be so that the whole honeycomb is in the part of the picture nothing lies over. */
export function overviewDistance(plan: Floorplan, center: Vector3, fov: number, size: { width: number; height: number }, insets: Insets): number {
  const view = new Vector3().setFromSphericalCoords(1, POLAR, AZIMUTH);
  const right = new Vector3(0, 1, 0).cross(view).normalize();
  const up = view.clone().cross(right);
  const tan = Math.tan((fov * Math.PI) / 360) / Math.max(1, size.height);
  const tanUp = tan * Math.max(160, size.height - insets.top);
  const tanSide = tan * Math.max(160, size.width - insets.right);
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
