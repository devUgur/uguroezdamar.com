import type { FigureView } from "../../../world/simulation";
import { CYCLE_LENGTH, HIP_HEIGHT, LEG_SWING } from "./skeleton";

/**
 * Everything that moves on a figure as a flat list of numbers: blending two poses is blending numbers, and one pose per
 * figure is written over and over instead of making new ones every frame.
 */
export const POSE_KEYS = [
  "hip",
  "lean",
  "sway",
  "turn",
  "headPitch",
  "headYaw",
  "headTilt",
  "rightPitch",
  "rightRoll",
  "rightBend",
  "leftPitch",
  "leftRoll",
  "leftBend",
  "legRight",
  "kneeRight",
  "footRight",
  "legLeft",
  "kneeLeft",
  "footLeft",
  "spread",
  /** 1 smiles, 0 is neutral, -1 is sad. */
  "smile",
  "mouth",
  "brows",
  "eyes",
] as const;

export type Pose = Record<(typeof POSE_KEYS)[number], number>;

const LEG_KEYS = new Set<string>(["legRight", "kneeRight", "footRight", "legLeft", "kneeLeft", "footLeft", "hip"]);

export function createPose(): Pose {
  return Object.fromEntries(POSE_KEYS.map((key) => [key, 0])) as Pose;
}

/** A moment between 0 and 1 that comes round every `period` seconds and lasts for `share` of it. */
function moment(time: number, period: number, share: number): number {
  const at = (time % period) / period;
  return at < share ? Math.sin((at / share) * Math.PI) : 0;
}

function arms(pose: Pose, right: readonly [number, number, number], left: readonly [number, number, number]): void {
  [pose.rightPitch, pose.rightBend, pose.rightRoll] = right;
  [pose.leftPitch, pose.leftBend, pose.leftRoll] = left;
}

function rest(pose: Pose, view: FigureView, time: number): void {
  const breath = Math.sin(time * 1.7);
  pose.hip = HIP_HEIGHT;
  pose.lean = 0.015 + breath * 0.014;
  pose.sway = Math.sin(time * 0.6) * 0.025;
  pose.turn = Math.sin(time * 0.37) * 0.05;
  pose.headPitch = breath * 0.02;
  pose.headYaw = Math.sin(time * 0.43) * 0.24;
  pose.headTilt = Math.sin(time * 0.31) * 0.05;
  arms(pose, [0.04, -0.2, -0.1], [0.04, -0.2, 0.1]);
  pose.legRight = pose.kneeRight = pose.footRight = 0;
  pose.legLeft = pose.kneeLeft = pose.footLeft = 0;
  pose.spread = 0;
  pose.smile = 0.55;
  pose.mouth = 0;
  pose.brows = 0;
  pose.eyes = time % 4.1 < 0.11 ? 0.08 : 1;
  if (view.seat > 0) {
    pose.hip = view.seat + 0.085;
    pose.legRight = pose.legLeft = -1.5;
    pose.kneeRight = pose.kneeLeft = 1.45;
    pose.spread = 0.07;
  }
}

function walk(pose: Pose, view: FigureView): void {
  // The phase is the ground covered, not the clock: faster or slower frames never change the stride.
  const phase = (view.odometer / CYCLE_LENGTH) * Math.PI * 2;
  const swing = Math.sin(phase);
  const lift = (angle: number) => Math.max(0, Math.cos(angle));
  pose.hip = HIP_HEIGHT - 0.028 + Math.abs(Math.cos(phase)) * 0.04;
  pose.lean = 0.07;
  pose.sway = Math.cos(phase) * 0.035;
  pose.turn = swing * 0.1;
  pose.headYaw = -swing * 0.06;
  pose.headPitch = -0.03;
  pose.legLeft = -swing * LEG_SWING;
  pose.kneeLeft = lift(phase) * 0.85 + 0.06;
  pose.footLeft = swing * 0.2 - lift(phase) * 0.25;
  pose.legRight = swing * LEG_SWING;
  pose.kneeRight = lift(phase + Math.PI) * 0.85 + 0.06;
  pose.footRight = -swing * 0.2 - lift(phase + Math.PI) * 0.25;
  arms(pose, [-swing * 0.55, -0.35, -0.1], [swing * 0.55, -0.35, 0.1]);
}

/** The cup is in the left hand: carried in front of the body, lifted to the face now and then. */
function holdCup(pose: Pose, sip: number): void {
  pose.leftPitch = -0.42 - sip * 0.62;
  pose.leftBend = -1.35 - sip * 0.65;
  pose.leftRoll = 0.02 - sip * 0.14;
  pose.headPitch += sip * -0.16;
  if (sip > 0.5) pose.eyes = Math.min(pose.eyes, 0.35);
}

/** Writes the pose a figure moves towards. `time` runs with a different offset per figure, so nobody moves in step. */
export function poseFor(pose: Pose, view: FigureView, time: number): void {
  rest(pose, view, time);
  switch (view.posture) {
    case "walk":
      walk(pose, view);
      if (view.carriesCup) holdCup(pose, 0);
      break;
    case "type": {
      const pause = moment(time, 11, 0.16);
      pose.lean = 0.13;
      pose.headPitch = 0.12 - pause * 0.14 + Math.sin(time * 0.9) * 0.03;
      pose.headYaw = Math.sin(time * 0.55) * 0.09 + pause * 0.25;
      pose.smile = 0.25;
      pose.brows = -0.25 + pause * 0.8;
      arms(pose, [-0.82 + Math.sin(time * 12) * 0.05 * (1 - pause), -0.72, 0.1], [-0.82 + Math.sin(time * 10.3 + 1.7) * 0.05 * (1 - pause), -0.72, -0.1]);
      // Now and then a hand goes to the chin.
      if (pause > 0) arms(pose, [-0.82 - pause * 0.2, -0.72 - pause * 1.35, 0.1 + pause * 0.2], [-0.82, -0.72, -0.1]);
      break;
    }
    case "raise":
      pose.headYaw = Math.sin(time * 0.8) * 0.3;
      pose.brows = 0.7;
      pose.smile = 0.3;
      pose.lean = -0.03;
      arms(pose, [-2.95, -0.25, -0.12 + Math.sin(time * 4.2) * 0.18], [-0.6, -0.9, -0.04]);
      break;
    case "slump":
      pose.lean = 0.42;
      pose.headPitch = 0.4 + Math.sin(time * 0.8) * 0.04;
      pose.headYaw = moment(time, 7, 0.4) * Math.sin(time * 5) * 0.2;
      pose.smile = -0.9;
      pose.brows = -0.6;
      arms(pose, [-1.15, -1.75, 0.22], [-1.15, -1.75, -0.22]);
      break;
    case "talk":
      pose.headPitch = Math.sin(time * 3.1) * 0.06;
      pose.headYaw = Math.sin(time * 0.9) * 0.28;
      pose.headTilt = Math.sin(time * 1.3) * 0.1;
      pose.smile = 0.7;
      pose.mouth = 0.5 + Math.sin(time * 11) * 0.35 + Math.sin(time * 7.3) * 0.15;
      pose.brows = Math.sin(time * 1.9) * 0.5;
      arms(pose, [-0.5 + Math.sin(time * 2.6) * 0.25, -1.1 + Math.sin(time * 3.3) * 0.3, -0.18], [-0.55 + Math.sin(time * 2.2 + 1) * 0.25, -1.15 + Math.sin(time * 2.9) * 0.3, 0.18]);
      if (view.carriesCup) holdCup(pose, 0);
      break;
    case "listen": {
      const nod = moment(time, 3.4, 0.35) * Math.abs(Math.sin(time * 6));
      const laugh = moment(time, 12.7, 0.14);
      pose.headPitch = 0.03 + nod * 0.14 - laugh * 0.15;
      pose.headYaw = Math.sin(time * 0.5) * 0.12;
      pose.headTilt = 0.08;
      pose.smile = 0.75 + laugh * 0.25;
      pose.mouth = laugh * 0.8;
      pose.lean = laugh * Math.sin(time * 14) * 0.02;
      arms(pose, [0.02, -0.35, -0.08], [0.02, -0.35, 0.08]);
      if (view.carriesCup) holdCup(pose, moment(time, 9, 0.22));
      break;
    }
    case "brew":
      pose.lean = 0.08;
      pose.headPitch = 0.16;
      pose.headYaw = Math.sin(time * 0.6) * 0.1;
      arms(pose, [-1.15 + Math.sin(time * 1.4) * 0.08, -0.45, 0], [0.04, -0.25, 0.1]);
      break;
    case "lounge":
      pose.lean = -0.16;
      pose.headYaw = Math.sin(time * 0.35) * 0.45;
      pose.headPitch = -0.02;
      pose.smile = 0.85;
      pose.legLeft = -1.42;
      pose.kneeLeft = 1.2;
      arms(pose, [-0.3, -0.75, 0.12], [-0.3, -0.75, -0.12]);
      break;
    case "drink":
      if (view.seat > 0) pose.lean = -0.1;
      pose.smile = 0.8;
      arms(pose, [-0.2, -0.5, 0], [0, 0, 0]);
      holdCup(pose, moment(time, 6.5, 0.3));
      break;
    case "play": {
      const goal = moment(time, 9.3, 0.12);
      pose.lean = 0.2 - goal * 0.25;
      pose.headPitch = 0.26 - goal * 0.3;
      pose.headYaw = Math.sin(time * 1.9) * 0.2;
      pose.turn = Math.sin(time * 3.2) * 0.08;
      pose.smile = 0.6 + goal * 0.4;
      pose.mouth = goal * 0.9;
      pose.brows = -0.3 + goal;
      arms(pose, [-0.85 + Math.sin(time * 7) * 0.12 - goal * 1.9, -0.6 + Math.sin(time * 9) * 0.1, -0.2], [-0.85 + Math.sin(time * 8 + 2) * 0.12, -0.6 + Math.sin(time * 10) * 0.1, 0.2]);
      break;
    }
    case "read":
      pose.headPitch = 0.3;
      pose.headYaw = Math.sin(time * 1.1) * 0.06;
      pose.smile = 0.5;
      arms(pose, [-0.5, -1.15 - moment(time, 7, 0.1) * 0.25, 0.14], [-0.5, -1.15, -0.2]);
      break;
    default:
      if (view.carriesCup) holdCup(pose, moment(time, 8, 0.25));
  }
}

/** Moves a pose towards another, equally fast at any frame rate. */
export function blendPose(current: Pose, target: Pose, seconds: number): void {
  const share = 1 - Math.exp(-10 * seconds);
  // Legs on the ground follow faster, or the feet would lag behind the floor; eyes and mouth are quick anyway.
  const quick = 1 - Math.exp(-26 * seconds);
  for (const key of POSE_KEYS) {
    const fast = LEG_KEYS.has(key) || key === "eyes" || key === "mouth";
    current[key] += (target[key] - current[key]) * (fast ? quick : share);
  }
}
