import { Bone, Skeleton } from "three";

/**
 * Bones of a figure and where their joints are (meters, feet on the floor, looking along +z). The figure is a little
 * person of about a meter and a half with a large head: friendly from near, readable from far.
 */
export const HIP_HEIGHT = 0.6;
export const THIGH = 0.25;
export const SHIN = 0.27;
export const FOOT = 0.08;
/** One full cycle (two steps) of legs of this length at this swing covers this ground: feet do not slide. */
export const LEG_SWING = 0.5;
export const CYCLE_LENGTH = 4 * (THIGH + SHIN + FOOT) * Math.sin(LEG_SWING);

export const JOINTS = {
  hip: { parent: null, at: [0, HIP_HEIGHT, 0] },
  spine: { parent: "hip", at: [0, 0.68, 0] },
  head: { parent: "spine", at: [0, 1.04, 0] },
  eyes: { parent: "head", at: [0, 1.235, 0.15] },
  brows: { parent: "head", at: [0, 1.305, 0.16] },
  mouth: { parent: "head", at: [0, 1.135, 0.165] },
  armRight: { parent: "spine", at: [-0.175, 0.955, 0] },
  foreRight: { parent: "armRight", at: [-0.2, 0.765, 0] },
  armLeft: { parent: "spine", at: [0.175, 0.955, 0] },
  foreLeft: { parent: "armLeft", at: [0.2, 0.765, 0] },
  legRight: { parent: "hip", at: [-0.085, HIP_HEIGHT, 0] },
  shinRight: { parent: "legRight", at: [-0.085, HIP_HEIGHT - THIGH, 0] },
  footRight: { parent: "shinRight", at: [-0.085, FOOT, 0] },
  legLeft: { parent: "hip", at: [0.085, HIP_HEIGHT, 0] },
  shinLeft: { parent: "legLeft", at: [0.085, HIP_HEIGHT - THIGH, 0] },
  footLeft: { parent: "shinLeft", at: [0.085, FOOT, 0] },
  /** In the hand of the figure; the cup and the book hang here and stay upright. */
  cup: { parent: "foreLeft", at: [0.2, 0.555, 0.07] },
  book: { parent: "foreRight", at: [-0.04, 0.54, 0.1] },
} as const satisfies Record<string, { parent: string | null; at: readonly [number, number, number] }>;

export type BoneName = keyof typeof JOINTS;

const NAMES = Object.keys(JOINTS) as BoneName[];

/** Index of a bone in the skeleton, as the skin of the mesh refers to it. */
export const BONE = Object.fromEntries(NAMES.map((name, index) => [name, index])) as Record<BoneName, number>;

export type Bones = Record<BoneName, Bone>;

export function createSkeleton(): { bones: Bones; skeleton: Skeleton; root: Bone } {
  const bones = Object.fromEntries(NAMES.map((name) => [name, new Bone()])) as Bones;
  for (const name of NAMES) {
    const { parent, at } = JOINTS[name];
    const from = parent ? JOINTS[parent].at : ([0, 0, 0] as const);
    bones[name].position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    if (parent) bones[parent].add(bones[name]);
  }
  bones.hip.updateMatrixWorld(true);
  return { bones, skeleton: new Skeleton(NAMES.map((name) => bones[name])), root: bones.hip };
}
