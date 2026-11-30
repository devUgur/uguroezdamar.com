import type { FigureView } from "../../../world/simulation";
import { CYCLE_LENGTH, HIP_HEIGHT, LEG_SWING } from "./body";

/** Angles of one arm or leg (radians). Negative pitch lifts forward. */
export interface Limb {
  pitch: number;
  roll: number;
  bend: number;
}

/** Everything that moves on a figure, as plain numbers: blending two poses is blending numbers. */
export interface Pose {
  hip: number;
  spine: number;
  sway: number;
  headPitch: number;
  headYaw: number;
  armLeft: Limb;
  armRight: Limb;
  legLeft: Limb;
  legRight: Limb;
}

const limb = (pitch = 0, bend = 0, roll = 0): Limb => ({ pitch, roll, bend });

function base(view: FigureView, time: number): Pose {
  const breath = Math.sin(time * 1.6) * 0.012;
  const pose: Pose = {
    hip: HIP_HEIGHT,
    spine: 0.02 + breath,
    sway: Math.sin(time * 0.7) * 0.02,
    headPitch: breath * 2,
    headYaw: Math.sin(time * 0.43) * 0.22,
    armLeft: limb(0.05, -0.18, -0.1),
    armRight: limb(0.05, -0.18, 0.1),
    legLeft: limb(),
    legRight: limb(),
  };
  if (view.seat > 0) {
    pose.hip = view.seat + 0.1;
    pose.legLeft = limb(-1.5, 1.5, -0.06);
    pose.legRight = limb(-1.5, 1.5, 0.06);
  }
  return pose;
}

function walk(pose: Pose, view: FigureView): void {
  // The phase is the ground covered, not the clock: faster or slower frames never change the stride.
  const phase = (view.odometer / CYCLE_LENGTH) * Math.PI * 2;
  const swing = Math.sin(phase);
  const lift = (angle: number) => Math.max(0, Math.cos(angle)) * 0.75;
  pose.hip = HIP_HEIGHT - 0.03 + Math.abs(Math.cos(phase)) * 0.035;
  pose.spine = 0.07;
  pose.sway = swing * 0.04;
  pose.headYaw = 0;
  pose.legLeft = limb(-swing * LEG_SWING, lift(phase), 0);
  pose.legRight = limb(swing * LEG_SWING, lift(phase + Math.PI), 0);
  pose.armLeft = limb(swing * 0.5, -0.3, -0.08);
  pose.armRight = limb(-swing * 0.5, -0.3, 0.08);
}

/** A cup is carried in front of the body and lifted to the face now and then. */
function holdCup(pose: Pose, sip: number): void {
  pose.armRight = limb(-0.55 - sip * 0.5, -1.35 - sip * 0.6, 0.02);
  pose.headPitch += sip * -0.18;
}

/** A moment between 0 and 1 that comes round every `period` seconds and lasts for `share` of it. */
function moment(time: number, period: number, share: number): number {
  const at = (time % period) / period;
  return at < share ? Math.sin((at / share) * Math.PI) : 0;
}

/** The pose a figure moves towards. `time` runs with a different offset per figure, so nobody moves in step. */
export function poseFor(view: FigureView, time: number): Pose {
  const pose = base(view, time);
  switch (view.posture) {
    case "walk":
      walk(pose, view);
      if (view.carriesCup) holdCup(pose, 0);
      break;
    case "type": {
      const left = Math.sin(time * 13) * 0.07;
      const right = Math.sin(time * 11 + 1.7) * 0.07;
      pose.spine = 0.16;
      pose.headPitch = 0.12 + Math.sin(time * 0.9) * 0.03;
      pose.headYaw = Math.sin(time * 0.55) * 0.08;
      pose.armLeft = limb(-0.72 + left, -0.78, 0.1);
      pose.armRight = limb(-0.72 + right, -0.78, -0.1);
      break;
    }
    case "raise":
      pose.headYaw = Math.sin(time * 0.8) * 0.3;
      pose.armLeft = limb(-0.6, -0.8, 0.05);
      pose.armRight = limb(-2.85, -0.2, 0.18 + Math.sin(time * 4.2) * 0.16);
      break;
    case "slump":
      pose.spine = 0.5;
      pose.headPitch = 0.45;
      pose.headYaw = 0;
      pose.armLeft = limb(-0.9, -0.5, 0.1);
      pose.armRight = limb(-0.9, -0.5, -0.1);
      break;
    case "talk":
      pose.headPitch = Math.sin(time * 3.1) * 0.06;
      pose.headYaw = Math.sin(time * 0.9) * 0.28;
      pose.armLeft = limb(-0.5 + Math.sin(time * 2.6) * 0.22, -1.05 + Math.sin(time * 3.3) * 0.25, -0.2);
      pose.armRight = limb(-0.55 + Math.sin(time * 2.2 + 1) * 0.25, -1.1 + Math.sin(time * 2.9) * 0.25, 0.2);
      if (view.carriesCup) holdCup(pose, 0);
      break;
    case "listen":
      pose.headPitch = 0.03 + moment(time, 3.4, 0.35) * 0.14 * Math.abs(Math.sin(time * 6));
      pose.headYaw = Math.sin(time * 0.5) * 0.12;
      if (view.carriesCup) holdCup(pose, moment(time, 9, 0.22));
      break;
    case "brew":
      pose.spine = 0.1;
      pose.headPitch = 0.16;
      pose.headYaw = 0;
      pose.armRight = limb(-1.15 + Math.sin(time * 1.4) * 0.08, -0.5, 0);
      break;
    case "lounge":
      pose.spine = -0.14;
      pose.headYaw = Math.sin(time * 0.35) * 0.4;
      pose.armLeft = limb(-0.35, -0.55, 0.1);
      pose.armRight = limb(-0.35, -0.55, -0.1);
      break;
    case "drink":
      if (view.seat > 0) pose.spine = -0.08;
      pose.armLeft = limb(-0.25, -0.5, 0);
      holdCup(pose, moment(time, 6.5, 0.3));
      break;
    case "play":
      pose.spine = 0.2;
      pose.headPitch = 0.22;
      pose.headYaw = Math.sin(time * 1.9) * 0.2;
      pose.armLeft = limb(-0.85 + Math.sin(time * 7) * 0.12, -0.5 + Math.sin(time * 9) * 0.1, -0.25);
      pose.armRight = limb(-0.85 + Math.sin(time * 8 + 2) * 0.12, -0.5 + Math.sin(time * 10) * 0.1, 0.25);
      break;
    case "read":
      pose.headPitch = 0.28;
      pose.headYaw = Math.sin(time * 1.1) * 0.06;
      pose.armLeft = limb(-0.62, -1.15, 0.28);
      pose.armRight = limb(-0.62, -1.15 - moment(time, 7, 0.1) * 0.3, -0.28);
      break;
    default:
      if (view.carriesCup) holdCup(pose, moment(time, 8, 0.25));
  }
  return pose;
}

function approach(current: number, target: number, share: number): number {
  return current + (target - current) * share;
}

function approachLimb(current: Limb, target: Limb, share: number): void {
  current.pitch = approach(current.pitch, target.pitch, share);
  current.roll = approach(current.roll, target.roll, share);
  current.bend = approach(current.bend, target.bend, share);
}

/** Moves a pose towards another, equally fast at any frame rate. */
export function blendPose(current: Pose, target: Pose, seconds: number): void {
  const share = 1 - Math.exp(-11 * seconds);
  current.hip = approach(current.hip, target.hip, share);
  current.spine = approach(current.spine, target.spine, share);
  current.sway = approach(current.sway, target.sway, share);
  current.headPitch = approach(current.headPitch, target.headPitch, share);
  current.headYaw = approach(current.headYaw, target.headYaw, share);
  approachLimb(current.armLeft, target.armLeft, share);
  approachLimb(current.armRight, target.armRight, share);
  // Legs on the ground follow at once, or the feet would lag behind the floor.
  const legs = Math.min(1, share * 2.2);
  approachLimb(current.legLeft, target.legLeft, legs);
  approachLimb(current.legRight, target.legRight, legs);
}
