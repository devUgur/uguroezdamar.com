import { BufferAttribute, type BufferGeometry, BufferGeometry as Geometry, type Color, Float32BufferAttribute, Uint16BufferAttribute, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** One ring of a loft: an ellipse at a height, optionally shifted. */
export interface Ring {
  y: number;
  rx: number;
  rz?: number;
  x?: number;
  z?: number;
}

/** Skin of rings with round shading: torsos, limbs and heads are all made of it. Rings run from bottom to top. */
export function loft(rings: readonly Ring[], segments = 14): BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const stride = segments + 1;
  for (const { y, rx, rz = rx, x = 0, z = 0 } of rings) {
    for (let step = 0; step <= segments; step += 1) {
      // Seam at the back, so the face is not cut.
      const angle = (step / segments) * Math.PI * 2 + Math.PI;
      positions.push(x + Math.sin(angle) * rx, y, z + Math.cos(angle) * rz);
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring += 1) {
    for (let step = 0; step < segments; step += 1) {
      const a = ring * stride + step;
      const b = a + 1;
      indices.push(a, b, a + stride, b, b + stride, a + stride);
    }
  }
  for (const [end, ring] of [[0, rings[0]], [rings.length - 1, rings[rings.length - 1]]] as const) {
    if (!ring) continue;
    const center = positions.length / 3;
    positions.push(ring.x ?? 0, ring.y, ring.z ?? 0);
    for (let step = 0; step < segments; step += 1) {
      const a = end * stride + step;
      if (end === 0) indices.push(center, a + 1, a);
      else indices.push(center, a, a + 1);
    }
  }
  const geometry = new Geometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Which bones move a vertex: one, or two blended by the share of the second. */
export type Skin = number | ((point: Vector3) => readonly [first: number, second: number, share: number]);

export type Paint = Color | ((point: Vector3) => Color);

/** Collects painted, skinned pieces and merges them into the one mesh a figure is drawn with. */
export class Sculptor {
  private readonly pieces: BufferGeometry[] = [];

  add(source: BufferGeometry, paint: Paint, skin: Skin): this {
    const geometry = source.index ? source : indexed(source);
    for (const name of Object.keys(geometry.attributes)) if (name !== "position" && name !== "normal") geometry.deleteAttribute(name);
    const position = geometry.getAttribute("position");
    const colors = new Float32Array(position.count * 3);
    const bones = new Uint16Array(position.count * 4);
    const weights = new Float32Array(position.count * 4);
    const point = new Vector3();
    for (let index = 0; index < position.count; index += 1) {
      point.fromBufferAttribute(position, index);
      (typeof paint === "function" ? paint(point) : paint).toArray(colors, index * 3);
      const [first, second, share] = typeof skin === "function" ? skin(point) : [skin, skin, 0];
      bones.set([first, second, 0, 0], index * 4);
      weights.set([1 - share, share, 0, 0], index * 4);
    }
    geometry.setAttribute("color", new BufferAttribute(colors, 3));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(bones, 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
    this.pieces.push(geometry);
    return this;
  }

  build(): BufferGeometry {
    const merged = mergeGeometries(this.pieces);
    for (const piece of this.pieces) piece.dispose();
    this.pieces.length = 0;
    return merged;
  }
}

function indexed(geometry: BufferGeometry): BufferGeometry {
  geometry.setIndex(Array.from({ length: geometry.getAttribute("position").count }, (_, index) => index));
  return geometry;
}

/** Blends from one bone to the next around a joint at this height: below it the second, above the first. */
export function joint(first: number, second: number, y: number, softness = 0.05): Skin {
  return (point) => {
    const share = Math.min(1, Math.max(0, (y + softness - point.y) / (2 * softness)));
    return [first, second, share * share * (3 - 2 * share)];
  };
}
