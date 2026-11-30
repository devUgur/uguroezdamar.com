import { BoxGeometry, type BufferGeometry, CapsuleGeometry, Color, CylinderGeometry, SphereGeometry, TorusGeometry, type Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { addGlasses, addHair, addHeadphones, HEAD } from "./hair";
import type { Look } from "./looks";
import { joint, loft, Sculptor, type Paint, type Skin } from "./sculpt";
import { BONE, HIP_HEIGHT, THIGH } from "./skeleton";

/** The colors of one person, taken from the tokens by the palette. */
export interface PersonColors {
  skin: Color;
  blush: Color;
  hair: Color;
  top: Color;
  inner: Color;
  legs: Color;
  shoes: Color;
  accent: Color;
  ink: Color;
  white: Color;
  lips: Color;
  wood: Color;
}

const SIDES = [
  { sign: -1, arm: BONE.armRight, fore: BONE.foreRight, leg: BONE.legRight, shin: BONE.shinRight, foot: BONE.footRight },
  { sign: 1, arm: BONE.armLeft, fore: BONE.foreLeft, leg: BONE.legLeft, shin: BONE.shinLeft, foot: BONE.footLeft },
] as const;

const shade = (color: Color, amount: number): Color => color.clone().multiplyScalar(amount);

function ellipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number, detail = 12): BufferGeometry {
  return new SphereGeometry(1, detail, Math.max(6, detail - 4)).scale(rx, ry, rz).translate(x, y, z);
}

/** Angle around the body: 0 is the middle of the front. */
const frontAngle = (point: Vector3): number => Math.abs(Math.atan2(point.x, point.z));

function torsoPaint(look: Look, colors: PersonColors): Paint {
  const { top, inner, legs } = colors;
  const belt = shade(legs, 0.8);
  return (point) => {
    if (point.y < 0.62) return legs;
    if (point.y < 0.64) return look.outfit === "dungarees" ? legs : belt;
    switch (look.outfit) {
      case "blazer":
      case "cardigan":
        return frontAngle(point) < 0.3 + Math.max(0, point.y - 0.8) * 1.1 ? inner : top;
      case "stripes":
        return Math.floor((point.y - 0.6) / 0.052) % 2 ? inner : top;
      case "dungarees":
        return point.y < 0.75 || (point.y < 0.9 && frontAngle(point) < 0.6) ? legs : top;
      default:
        return top;
    }
  };
}

function addTorso(sculptor: Sculptor, look: Look, colors: PersonColors): void {
  const wide = look.outfit === "hoodie" || look.outfit === "cardigan" ? 1.06 : 1;
  const rings = [
    { y: 0.545, rx: 0.1, rz: 0.085 },
    { y: 0.565, rx: 0.14, rz: 0.112 },
    { y: 0.6, rx: 0.158, rz: 0.126 },
    { y: 0.64, rx: 0.156 * wide, rz: 0.124 * wide },
    { y: 0.695, rx: 0.152 * wide, rz: 0.118 * wide },
    { y: 0.75, rx: 0.154 * wide, rz: 0.118 * wide },
    { y: 0.81, rx: 0.161 * wide, rz: 0.12 * wide },
    { y: 0.87, rx: 0.168 * wide, rz: 0.12 },
    { y: 0.92, rx: 0.168, rz: 0.114 },
    { y: 0.96, rx: 0.15, rz: 0.1 },
    { y: 0.99, rx: 0.112, rz: 0.082 },
    { y: 1.01, rx: 0.07, rz: 0.066 },
  ];
  sculptor.add(loft(rings, 24), torsoPaint(look, colors), joint(BONE.spine, BONE.hip, 0.68, 0.06));
  sculptor.add(loft([{ y: 0.99, rx: 0.06 }, { y: 1.03, rx: 0.053 }, { y: 1.09, rx: 0.056 }], 12), shade(colors.skin, 0.94), joint(BONE.head, BONE.spine, 1.03, 0.03));
}

function addClothes(sculptor: Sculptor, look: Look, colors: PersonColors): void {
  const { top, inner, accent, legs, ink, white } = colors;
  const onSpine = (geometry: BufferGeometry, paint: Paint) => sculptor.add(geometry, paint, BONE.spine);
  switch (look.outfit) {
    case "hoodie":
      onSpine(new TorusGeometry(0.095, 0.042, 8, 20).rotateX(Math.PI / 2 + 0.25).scale(1.1, 1, 1).translate(0, 1.0, -0.025), shade(top, 0.92));
      onSpine(ellipsoid(0, 0.95, -0.13, 0.11, 0.09, 0.055), shade(top, 0.9));
      onSpine(new RoundedBoxGeometry(0.2, 0.09, 0.03, 2, 0.014).rotateX(0.06).translate(0, 0.735, 0.118), shade(top, 0.88));
      for (const side of [-1, 1]) onSpine(new CapsuleGeometry(0.008, 0.07, 3, 6).translate(side * 0.035, 0.91, 0.117), white);
      break;
    case "blazer":
      for (const side of [-1, 1]) onSpine(new RoundedBoxGeometry(0.055, 0.17, 0.016, 2, 0.007).rotateZ(side * 0.38).rotateX(-0.12).translate(side * 0.062, 0.91, 0.118), shade(top, 0.85));
      onSpine(new RoundedBoxGeometry(0.04, 0.17, 0.012, 2, 0.005).translate(0, 0.865, 0.125), accent);
      onSpine(new RoundedBoxGeometry(0.048, 0.034, 0.02, 2, 0.008).translate(0, 0.962, 0.104), shade(accent, 0.9));
      break;
    case "cardigan":
      for (const y of [0.7, 0.76, 0.82]) onSpine(ellipsoid(0.058, y, 0.124, 0.011, 0.011, 0.007, 8), white);
      onSpine(new TorusGeometry(0.078, 0.02, 6, 18).rotateX(Math.PI / 2).translate(0, 1.0, 0), inner);
      break;
    case "stripes":
      onSpine(new TorusGeometry(0.075, 0.022, 6, 18).rotateX(Math.PI / 2).translate(0, 1.003, 0), inner);
      break;
    case "shirt":
      for (const side of [-1, 1]) onSpine(new RoundedBoxGeometry(0.075, 0.045, 0.02, 2, 0.008).rotateZ(side * -0.5).translate(side * 0.04, 0.985, 0.078), shade(top, 1.12));
      for (const y of [0.72, 0.79, 0.86, 0.93]) onSpine(ellipsoid(0, y, 0.121 - Math.max(0, y - 0.86) * 0.2, 0.008, 0.008, 0.006, 8), white);
      // A badge on a ribbon.
      for (const side of [-1, 1]) onSpine(new BoxGeometry(0.01, 0.16, 0.006).rotateZ(side * 0.3).translate(side * 0.036, 0.9, 0.122), ink);
      onSpine(new RoundedBoxGeometry(0.062, 0.078, 0.01, 2, 0.004).translate(0, 0.785, 0.126), white);
      break;
    case "dungarees":
      for (const side of [-1, 1]) {
        onSpine(new TorusGeometry(0.105, 0.017, 6, 16, Math.PI).rotateY(Math.PI / 2).scale(1, 1.05, 1.1).translate(side * 0.082, 0.895, 0), legs);
        onSpine(ellipsoid(side * 0.075, 0.895, 0.122, 0.015, 0.015, 0.008, 8), colors.wood);
      }
      onSpine(new RoundedBoxGeometry(0.12, 0.07, 0.016, 2, 0.007).translate(0, 0.8, 0.122), shade(legs, 0.88));
      break;
  }
  if (look.scarf) {
    onSpine(new TorusGeometry(0.088, 0.04, 8, 20).rotateX(Math.PI / 2).scale(1.05, 1, 1).translate(0, 1.0, 0.005), accent);
    onSpine(new RoundedBoxGeometry(0.075, 0.2, 0.034, 2, 0.015).rotateZ(0.1).translate(0.05, 0.87, 0.125), shade(accent, 0.92));
  }
}

function addLimbs(sculptor: Sculptor, look: Look, colors: PersonColors): void {
  const rolled = look.outfit === "shirt" || look.outfit === "dungarees";
  const sleeve = colors.top;
  for (const { sign, arm, fore, leg, shin, foot } of SIDES) {
    const x = (y: number) => sign * (0.175 + (0.955 - y) * 0.13);
    const elbow = 0.765;
    const armPaint: Paint = (point) => {
      if (point.y < (rolled ? 0.79 : 0.6)) return colors.skin;
      if (look.outfit === "stripes") return Math.floor((point.y - 0.6) / 0.052) % 2 ? colors.inner : colors.top;
      return sleeve;
    };
    const ring = (y: number, rx: number) => ({ y, rx, rz: rx, x: x(y) });
    sculptor.add(loft([ring(0.575, 0.036), ring(0.6, 0.044), ring(0.64, 0.047), ring(0.7, 0.05), ring(0.74, 0.051), ring(elbow, 0.052), ring(0.79, 0.053), ring(0.85, 0.056), ring(0.91, 0.06), ring(0.95, 0.06), ring(0.985, 0.046), ring(1, 0.02)], 12), armPaint, joint(arm, fore, elbow, 0.04));
    if (!rolled) sculptor.add(new TorusGeometry(0.043, 0.012, 6, 14).rotateX(Math.PI / 2).translate(x(0.602), 0.602, 0), shade(sleeve, 0.85), fore);
    sculptor.add(ellipsoid(x(0.54), 0.54, 0.004, 0.04, 0.052, 0.046), colors.skin, fore);
    sculptor.add(ellipsoid(x(0.555) - sign * 0.02, 0.556, 0.038, 0.018, 0.03, 0.018, 8), colors.skin, fore);

    const lx = sign * 0.085;
    const knee = HIP_HEIGHT - THIGH;
    const legRing = (y: number, rx: number, z = 0) => ({ y, rx, rz: rx, x: lx, z });
    sculptor.add(loft([legRing(0.075, 0.056), legRing(0.095, 0.06), legRing(0.16, 0.06), legRing(0.24, 0.063), legRing(0.31, 0.066), legRing(knee, 0.069), legRing(0.39, 0.071), legRing(0.46, 0.078), legRing(0.53, 0.084), legRing(0.585, 0.082), legRing(0.63, 0.06)], 14), colors.legs, joint(leg, shin, knee, 0.05));
    sculptor.add(new TorusGeometry(0.06, 0.013, 6, 16).rotateX(Math.PI / 2).translate(lx, 0.09, 0), shade(colors.legs, 1.12), shin);
    sculptor.add(ellipsoid(lx, 0.052, 0.035, 0.064, 0.05, 0.108), colors.shoes, foot);
    sculptor.add(ellipsoid(lx, 0.026, 0.034, 0.067, 0.026, 0.113), colors.white, foot);
    sculptor.add(new BoxGeometry(0.06, 0.008, 0.012).translate(lx, 0.093, 0.075), colors.white, foot);
  }
}

function addFace(sculptor: Sculptor, look: Look, colors: PersonColors): void {
  const { skin, blush, ink, white, lips } = colors;
  const head: Skin = BONE.head;
  // Round, a little narrower at the chin.
  const rings = Array.from({ length: 13 }, (_, index) => {
    const t = (index / 12) * Math.PI;
    const y = -Math.cos(t);
    const narrow = y < 0 ? 1 - 0.1 * y * y : 1;
    const width = Math.max(0.02, Math.sin(t)) * narrow;
    return { y: HEAD.y + y * HEAD.up, rx: HEAD.x * width, rz: HEAD.z * width * (y < -0.3 ? 0.97 : 1), z: y < -0.4 ? 0.012 : 0 };
  });
  sculptor.add(loft(rings, 24), skin, head);
  for (const side of [-1, 1]) {
    sculptor.add(ellipsoid(side * 0.2, HEAD.y - 0.015, -0.005, 0.028, 0.048, 0.036, 10), skin, head);
    sculptor.add(ellipsoid(side * 0.212, HEAD.y - 0.015, 0.006, 0.014, 0.028, 0.02, 8), blush, head);
    sculptor.add(ellipsoid(side * 0.12, HEAD.y - 0.06, 0.148, 0.036, 0.022, 0.012, 10), blush, head);
    sculptor.add(ellipsoid(side * 0.074, HEAD.y, 0.181, 0.025, 0.037, 0.014, 12), ink, BONE.eyes);
    sculptor.add(ellipsoid(side * 0.074 + 0.009, HEAD.y + 0.014, 0.193, 0.009, 0.011, 0.005, 8), white, BONE.eyes);
    sculptor.add(ellipsoid(side * 0.074 - 0.007, HEAD.y - 0.015, 0.193, 0.005, 0.006, 0.004, 6), white, BONE.eyes);
    sculptor.add(new CapsuleGeometry(0.0085, 0.046, 3, 8).rotateZ(Math.PI / 2 - side * 0.12).translate(side * 0.076, HEAD.y + 0.072, 0.182), shade(colors.hair, 0.8), BONE.brows);
  }
  sculptor.add(ellipsoid(0, HEAD.y - 0.035, 0.2, 0.022, 0.018, 0.018, 10), shade(skin, 0.95), head);
  // A smile: half a ring, turned over for a frown by its bone.
  sculptor.add(new TorusGeometry(0.04, 0.0085, 6, 14, Math.PI).rotateZ(Math.PI).translate(0, HEAD.y - 0.085, 0.183), lips, BONE.mouth);
  addHair(sculptor, look.style, colors.hair, colors.accent, look.beard, white);
  if (look.glasses) addGlasses(sculptor, ink);
  if (look.headphones) addHeadphones(sculptor, ink, colors.accent);
}

/** Cup and book are part of the figure: their bones are as small as nothing while nobody holds them. */
function addProps(sculptor: Sculptor, colors: PersonColors): void {
  const [cx, cy, cz] = [0.2, 0.555, 0.07];
  sculptor.add(new CylinderGeometry(0.044, 0.036, 0.085, 14).translate(cx, cy, cz), colors.accent, BONE.cup);
  sculptor.add(new CylinderGeometry(0.038, 0.038, 0.006, 12).translate(cx, cy + 0.041, cz), colors.wood, BONE.cup);
  sculptor.add(new TorusGeometry(0.024, 0.008, 6, 12).translate(cx + 0.048, cy, cz), colors.accent, BONE.cup);
  const [bx, by, bz] = [-0.04, 0.54, 0.1];
  for (const side of [-1, 1]) {
    sculptor.add(new BoxGeometry(0.13, 0.016, 0.18).rotateZ(side * 0.22).translate(bx + side * 0.063, by, bz), colors.accent, BONE.book);
    sculptor.add(new BoxGeometry(0.12, 0.014, 0.168).rotateZ(side * 0.22).translate(bx + side * 0.062, by + 0.012, bz), colors.white, BONE.book);
  }
}

/** One person as one mesh: a skin over the bones of skeleton.ts. */
export function buildPerson(look: Look, colors: PersonColors): BufferGeometry {
  const sculptor = new Sculptor();
  addTorso(sculptor, look, colors);
  addClothes(sculptor, look, colors);
  addLimbs(sculptor, look, colors);
  addFace(sculptor, look, colors);
  addProps(sculptor, colors);
  return sculptor.build();
}
