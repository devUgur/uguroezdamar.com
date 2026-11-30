import { BoxGeometry, BufferAttribute, type BufferGeometry, type Color, CylinderGeometry, Euler, Matrix4, Quaternion, SphereGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Pose2 } from "../../world/geometry";
import type { MaterialSlot, Part } from "../../world/parts";

/** How a surface reacts to light. The color is in the vertices, so one mesh per finish draws the whole office. */
export const FINISHES = ["matte", "metal", "glow", "glass"] as const;
export type Finish = (typeof FINISHES)[number];

const FINISH_OF_SLOT: Partial<Record<MaterialSlot, Finish>> = { metal: "metal", glow: "glow", glass: "glass" };

export interface BakeItem {
  parts: readonly Part[];
  pose?: Pose2;
  color: (slot: MaterialSlot) => Color;
}

function solid(part: Part): BufferGeometry {
  const [a, b, c] = part.size;
  switch (part.shape) {
    case "box": {
      const bevel = Math.min(part.bevel ?? 0.004, a / 2.02, b / 2.02, c / 2.02);
      // A rounded edge nobody can see costs nine times the triangles of a plain box.
      return bevel < 0.012 ? new BoxGeometry(a, b, c) : new RoundedBoxGeometry(a, b, c, bevel > 0.06 ? 3 : bevel > 0.03 ? 2 : 1, bevel);
    }
    case "cylinder":
      return new CylinderGeometry(c, a, b, a > 0.15 ? 24 : a > 0.06 ? 14 : 8);
    case "hexagon":
      // Corners at ±x, as a room has them in its own frame.
      return new CylinderGeometry(c, a, b, 6, 1, false, Math.PI / 6);
    case "sphere":
      return (Math.max(a, b, c) > 0.2 ? new SphereGeometry(1, 12, 8) : new SphereGeometry(1, 10, 7)).scale(a, b, c);
  }
}

/** Only what every geometry shares, without an index: merging needs equal attributes. */
function normalize(geometry: BufferGeometry, color: Color): BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  for (const name of Object.keys(flat.attributes)) if (name !== "position" && name !== "normal") flat.deleteAttribute(name);
  const count = flat.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let index = 0; index < count; index += 1) color.toArray(colors, index * 3);
  flat.setAttribute("color", new BufferAttribute(colors, 3));
  return flat;
}

/** Turns furniture data into one geometry per finish. */
export function bake(items: readonly BakeItem[]): Partial<Record<Finish, BufferGeometry>> {
  const collected: Record<Finish, BufferGeometry[]> = { matte: [], metal: [], glow: [], glass: [] };
  const up = new Vector3(0, 1, 0);
  const one = new Vector3(1, 1, 1);
  for (const { parts, pose, color } of items) {
    const world = new Matrix4().compose(new Vector3(pose?.x ?? 0, 0, pose?.z ?? 0), new Quaternion().setFromAxisAngle(up, pose?.yaw ?? 0), one);
    for (const part of parts) {
      const local = new Matrix4().compose(new Vector3(...part.at), new Quaternion().setFromEuler(new Euler(...(part.turn ?? [0, 0, 0]))), one);
      const geometry = normalize(solid(part), color(part.slot)).applyMatrix4(local.premultiply(world));
      collected[FINISH_OF_SLOT[part.slot] ?? "matte"].push(geometry);
    }
  }
  const baked: Partial<Record<Finish, BufferGeometry>> = {};
  for (const finish of FINISHES) {
    const geometries = collected[finish];
    if (!geometries.length) continue;
    baked[finish] = mergeGeometries(geometries);
    for (const geometry of geometries) geometry.dispose();
  }
  return baked;
}
