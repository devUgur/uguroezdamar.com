/** Plane geometry of the office in meters: x to the right, z towards the default camera. Yaw 0 looks along +z. */
export interface Vec2 {
  x: number;
  z: number;
}

/** A place with a direction, in a room's or the world's frame. */
export interface Pose2 extends Vec2 {
  yaw: number;
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

export function lerp(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

/** Rotates a point by a yaw, the way Three.js rotates around +y. */
export function rotate(point: Vec2, yaw: number): Vec2 {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return { x: point.x * cos + point.z * sin, z: -point.x * sin + point.z * cos };
}

/** A pose given in the frame of `parent`, in the frame `parent` lives in. */
export function place(parent: Pose2, child: Vec2 & { yaw?: number }): Pose2 {
  const turned = rotate(child, parent.yaw);
  return { x: parent.x + turned.x, z: parent.z + turned.z, yaw: parent.yaw + (child.yaw ?? 0) };
}

/** Yaw that makes a figure look from one point to another. */
export function yawToward(from: Vec2, to: Vec2): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

/** Turns `current` towards `target` along the shorter way by at most `maxStep` radians. */
export function turnToward(current: number, target: number, maxStep: number): number {
  const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + Math.max(-maxStep, Math.min(maxStep, difference));
}
