import { BoxGeometry, CapsuleGeometry, type Color, SphereGeometry, TorusGeometry, type BufferGeometry } from "three";
import type { Hairstyle } from "./looks";
import type { Sculptor } from "./sculpt";
import { BONE } from "./skeleton";

/** Middle of the head and its radii; hair, ears and glasses sit on it. */
export const HEAD = { y: 1.235, x: 0.205, up: 0.215, z: 0.2 } as const;

function ball(x: number, y: number, z: number, rx: number, ry = rx, rz = rx): BufferGeometry {
  return new SphereGeometry(1, 12, 9).scale(rx, ry, rz).translate(x, y, z);
}

/** A part of a sphere over the head, tilted back so that the face stays free. `reach`: how far down it goes (radians). */
function cap(scale: number, reach: number, tilt: number): BufferGeometry {
  return new SphereGeometry(1, 22, 12, 0, Math.PI * 2, 0, reach)
    .rotateX(-tilt)
    .scale(HEAD.x * scale, HEAD.up * scale, HEAD.z * scale)
    .translate(0, HEAD.y, 0);
}

/** Strands over the forehead, from one side to the other. */
function fringe(count: number, sweep: number, drop = 0): BufferGeometry[] {
  return Array.from({ length: count }, (_, index) => {
    const side = (index / (count - 1)) * 2 - 1;
    return ball(side * 0.125 + sweep * 0.03, HEAD.y + 0.135 - Math.abs(side) * 0.02 - drop, 0.135 - Math.abs(side) * 0.035, 0.062, 0.05, 0.05);
  });
}

const STYLES: Record<Exclude<Hairstyle, "beanie">, () => BufferGeometry[]> = {
  short: () => [cap(1.07, 1.75, 0.62), ...fringe(5, 1), ball(0.05, HEAD.y + 0.2, 0.06, 0.09, 0.06, 0.1), ball(-0.06, HEAD.y + 0.205, 0.03, 0.09, 0.055, 0.1)],
  swept: () => [cap(1.07, 1.7, 0.66), ball(0.02, HEAD.y + 0.2, 0.1, 0.16, 0.06, 0.09), ball(0.08, HEAD.y + 0.185, 0.13, 0.1, 0.05, 0.06), ball(-0.1, HEAD.y + 0.16, 0.1, 0.07, 0.05, 0.07)],
  bob: () => [
    cap(1.09, 1.95, 0.52),
    ...[-1, 1].flatMap((side) => [ball(side * 0.185, HEAD.y - 0.06, 0.02, 0.06, 0.17, 0.11), ball(side * 0.165, HEAD.y - 0.14, 0.05, 0.055, 0.08, 0.07)]),
    ball(0, HEAD.y - 0.09, -0.13, 0.17, 0.14, 0.085),
    ...fringe(6, 0, 0.012),
  ],
  bun: () => [cap(1.06, 1.85, 0.64), ball(0, HEAD.y + 0.22, -0.11, 0.095, 0.085, 0.095), ball(0, HEAD.y + 0.16, -0.1, 0.07, 0.06, 0.07), ...fringe(4, -1.2)],
  curly: () => [
    cap(1.06, 1.85, 0.5),
    ...Array.from({ length: 34 }, (_, index) => {
      // Evenly over the upper back of the head (golden angle).
      const t = index / 33;
      const y = 1 - t * 1.25;
      const ring = Math.sqrt(Math.max(0, 1 - y * y));
      const angle = index * 2.39996;
      const z = Math.cos(angle) * ring;
      const keep = z < 0.55 || y > 0.5;
      const grow = keep ? 1 : 0.001;
      return ball(Math.sin(angle) * ring * 0.215, HEAD.y + 0.03 + y * 0.215, z * 0.205 - 0.02, 0.075 * grow);
    }),
  ],
  ponytail: () => [cap(1.06, 1.9, 0.6), ball(0, HEAD.y + 0.12, -0.2, 0.05), ball(0, HEAD.y + 0.02, -0.26, 0.065, 0.11, 0.06), ball(0, HEAD.y - 0.12, -0.265, 0.055, 0.11, 0.05), ...fringe(5, 1.2)],
  long: () => [
    cap(1.08, 1.95, 0.55),
    ball(0, HEAD.y - 0.14, -0.12, 0.18, 0.25, 0.08),
    ...[-1, 1].map((side) => ball(side * 0.178, HEAD.y - 0.12, 0.0, 0.05, 0.21, 0.085)),
    ...fringe(5, 0.6),
  ],
};

export function addHair(sculptor: Sculptor, style: Hairstyle, color: Color, accent: Color, beard: boolean, beardColor: Color): void {
  if (style === "beanie") {
    sculptor.add(cap(1.1, 1.5, 0.35), accent, BONE.head);
    sculptor.add(new TorusGeometry(0.2, 0.034, 8, 26).rotateX(Math.PI / 2 - 0.3).scale(1.02, 1, 1.02).translate(0, HEAD.y + 0.07, -0.015), accent, BONE.head);
    sculptor.add(ball(0, HEAD.y + 0.245, -0.07, 0.05), beardColor, BONE.head);
    sculptor.add(cap(1.04, 1.95, 0.72), color, BONE.head);
  } else {
    for (const piece of STYLES[style]()) sculptor.add(piece, color, BONE.head);
  }
  if (!beard) return;
  // Along the jaw from ear to ear, and a moustache.
  for (let step = -4; step <= 4; step += 1) {
    const angle = (step / 4) * 1.35;
    sculptor.add(ball(Math.sin(angle) * 0.165, HEAD.y - 0.145 + Math.abs(step) * 0.026, Math.cos(angle) * 0.155, 0.062, 0.062, 0.05), color, BONE.head);
  }
  for (const side of [-1, 1]) sculptor.add(ball(side * 0.035, HEAD.y - 0.062, 0.185, 0.04, 0.016, 0.018), color, BONE.head);
}

export function addGlasses(sculptor: Sculptor, color: Color): void {
  for (const side of [-1, 1]) {
    sculptor.add(new TorusGeometry(0.054, 0.009, 6, 20).translate(side * 0.074, HEAD.y, 0.198), color, BONE.head);
    sculptor.add(new BoxGeometry(0.012, 0.012, 0.17).translate(side * 0.172, HEAD.y + 0.01, 0.112), color, BONE.head);
  }
  sculptor.add(new BoxGeometry(0.036, 0.011, 0.011).translate(0, HEAD.y + 0.008, 0.205), color, BONE.head);
}

export function addHeadphones(sculptor: Sculptor, shell: Color, pad: Color): void {
  sculptor.add(new TorusGeometry(0.235, 0.022, 8, 24, Math.PI).translate(0, HEAD.y + 0.01, -0.02), shell, BONE.head);
  for (const side of [-1, 1]) {
    sculptor.add(new CapsuleGeometry(0.065, 0.03, 4, 12).rotateZ(Math.PI / 2).translate(side * 0.232, HEAD.y - 0.01, -0.02), shell, BONE.head);
    sculptor.add(new SphereGeometry(0.058, 12, 8).scale(0.5, 1, 1).translate(side * 0.265, HEAD.y - 0.01, -0.02), pad, BONE.head);
  }
}
