import { box, cylinder, sphere, type Part } from "../../../world/parts";

/**
 * The figure: a small office robot whose face is a screen. Measures in meters; every joint has its parts in its own
 * frame with the joint at the origin, limbs hanging down along -y, the figure looking along +z.
 */
export const HIP_HEIGHT = 0.63;
export const THIGH = 0.28;
export const SHIN = 0.28;
export const UPPER_ARM = 0.23;
export const SPINE_TO_SHOULDER = 0.44;
export const SPINE_TO_NECK = 0.54;
/** One full cycle (two steps) of a leg of this length at this swing covers this ground: feet do not slide. */
export const LEG_SWING = 0.46;
export const CYCLE_LENGTH = 4 * (THIGH + SHIN + 0.07) * Math.sin(LEG_SWING);

export type Headgear = "antenna" | "headphones" | "cap" | "visor" | "bow" | "pencil";

const HEADGEAR_OF_ROLE: Record<string, Headgear> = {
  ceo: "bow",
  "product-analyst": "pencil",
  "scrum-master": "antenna",
  "tech-lead": "visor",
  "coding-agent": "headphones",
  "qa-reviewer": "visor",
  "devops-release": "cap",
};

export function headgearOfRole(role: string): Headgear {
  return HEADGEAR_OF_ROLE[role] ?? "antenna";
}

/** "wall" is the shell of the body, "accent" the color of the figure's room. */
export const TORSO: Part[] = [
  box("dark", [0.28, 0.16, 0.22], [0, 0.04, 0], { bevel: 0.07 }),
  box("wall", [0.42, 0.46, 0.3], [0, 0.3, 0], { bevel: 0.13 }),
  box("accent", [0.43, 0.12, 0.31], [0, 0.17, 0], { bevel: 0.05 }),
  box("accent", [0.14, 0.1, 0.02], [0.08, 0.38, 0.146], { bevel: 0.01 }),
  box("dark", [0.26, 0.26, 0.1], [0, 0.32, -0.17], { bevel: 0.04 }),
  cylinder("dark", 0.07, 0.08, [0, 0.54, 0]),
  ...[-1, 1].map((side) => sphere("accent", [0.09, 0.09, 0.09], [side * 0.22, SPINE_TO_SHOULDER, 0])),
];

const HEAD: Part[] = [
  box("wall", [0.48, 0.4, 0.4], [0, 0.22, 0], { bevel: 0.15 }),
  box("trim", [0.4, 0.27, 0.08], [0, 0.22, 0.172], { bevel: 0.04 }),
  box("dark", [0.37, 0.24, 0.08], [0, 0.22, 0.18], { bevel: 0.04 }),
  ...[-1, 1].map((side) => cylinder("accent", 0.08, 0.05, [side * 0.245, 0.22, 0], 0.07, [0, 0, (Math.PI / 2) * -side])),
];

const HEADGEAR: Record<Headgear, Part[]> = {
  antenna: [cylinder("metal", 0.012, 0.16, [0, 0.49, 0]), sphere("accent", [0.04, 0.04, 0.04], [0, 0.59, 0])],
  headphones: [
    ...Array.from({ length: 9 }, (_, index) => {
      const angle = (index / 8 - 0.5) * Math.PI;
      return box("dark", [0.06, 0.12, 0.07], [Math.sin(angle) * 0.265, 0.23 + Math.cos(angle) * 0.24, 0], { turn: [0, 0, Math.PI / 2 - angle], bevel: 0.02 });
    }),
    ...[-1, 1].map((side) => cylinder("dark", 0.11, 0.08, [side * 0.275, 0.2, 0], 0.11, [0, 0, Math.PI / 2])),
  ],
  cap: [cylinder("accent", 0.22, 0.09, [0, 0.43, -0.01], 0.17), box("accent", [0.3, 0.03, 0.2], [0, 0.4, 0.22], { bevel: 0.012 })],
  visor: [box("metal", [0.44, 0.035, 0.02], [0, 0.37, 0.205], { bevel: 0.008 }), box("accent", [0.5, 0.05, 0.36], [0, 0.39, 0.02], { bevel: 0.02 })],
  bow: [...[-1, 1].map((side) => box("accent", [0.13, 0.11, 0.04], [side * 0.075, -0.04, 0.16], { turn: [0, 0, side * 0.25], bevel: 0.018 })), sphere("dark", [0.03, 0.03, 0.025], [0, -0.04, 0.18])],
  pencil: [cylinder("accent", 0.018, 0.26, [0.265, 0.34, 0.02], 0.018, [1.2, 0, 0]), cylinder("paper", 0.018, 0.05, [0.265, 0.396, 0.162], 0.003, [1.2, 0, 0])],
};

export function headParts(headgear: Headgear): Part[] {
  return [...HEAD, ...HEADGEAR[headgear]];
}

export const THIGH_PARTS: Part[] = [cylinder("dark", 0.075, THIGH, [0, -THIGH / 2, 0], 0.085), sphere("wall", [0.085, 0.08, 0.085], [0, -THIGH, 0])];
export const SHIN_PARTS: Part[] = [cylinder("wall", 0.085, SHIN - 0.04, [0, -SHIN / 2, 0], 0.075), box("accent", [0.16, 0.09, 0.26], [0, -SHIN - 0.02, 0.045], { bevel: 0.04 })];
export const UPPER_ARM_PARTS: Part[] = [cylinder("dark", 0.05, UPPER_ARM, [0, -UPPER_ARM / 2, 0], 0.06), sphere("wall", [0.062, 0.062, 0.062], [0, -UPPER_ARM, 0])];
export const FOREARM_PARTS: Part[] = [cylinder("wall", 0.065, 0.19, [0, -0.1, 0], 0.055), sphere("accent", [0.072, 0.075, 0.072], [0, -0.22, 0])];
export const EYES: Part[] = [-1, 1].map((side) => box("glow", [0.052, 0.1, 0.012], [side * 0.085, 0, 0], { bevel: 0.005 }));
export const CUP: Part[] = [cylinder("paper", 0.042, 0.1, [0, 0, 0], 0.052), cylinder("wood", 0.044, 0.006, [0, 0.046, 0])];
export const BOOK: Part[] = [-1, 1].map((side) => box("paper", [0.15, 0.02, 0.2], [side * 0.072, 0, 0], { turn: [0, 0, side * 0.25], bevel: 0.006 }));
