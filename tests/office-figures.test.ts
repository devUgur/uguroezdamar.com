import { describe, expect, it } from "vitest";
import { Color } from "../apps/office/node_modules/three/build/three.module.js";
import { buildPerson, type PersonColors } from "../apps/office/src/features/agents/ui/world/figure/body.ts";
import { lookOf, OUTFITS, HAIRSTYLES } from "../apps/office/src/features/agents/ui/world/figure/looks.ts";
import { blendPose, createPose, POSE_KEYS, poseFor } from "../apps/office/src/features/agents/ui/world/figure/poses.ts";
import { createSkeleton, JOINTS } from "../apps/office/src/features/agents/ui/world/figure/skeleton.ts";
import type { FigureView, Posture } from "../apps/office/src/features/agents/world/simulation.ts";
import { hidesPlace, hidesRooms } from "../apps/office/src/features/agents/ui/world/architecture.ts";

const COLOR_NAMES = ["skin", "blush", "hair", "top", "inner", "legs", "shoes", "accent", "ink", "white", "lips", "wood"] as const;
const COLORS = Object.fromEntries(COLOR_NAMES.map((name) => [name, new Color(0.5, 0.5, 0.5)])) as unknown as PersonColors;
const POSTURES: Posture[] = ["walk", "stand", "type", "raise", "slump", "talk", "listen", "brew", "lounge", "drink", "play", "read"];
const view = (posture: Posture, more: Partial<FigureView> = {}): FigureView => ({ position: { x: 0, z: 0 }, yaw: 0, odometer: 0, posture, seat: 0, carriesCup: false, ...more });

describe("looks", () => {
  it("are the same for the same agent, and the team does not look alike", () => {
    expect(lookOf("somebody-new")).toEqual(lookOf("somebody-new"));
    const team = ["chef", "product-owner", "tech-lead", "reviewer", "developer", "devops", "scrum-master"].map(lookOf);
    expect(new Set(team.map(({ style }) => style)).size).toBe(team.length);
  });

  it("give newcomers every kind of outfit and hair", () => {
    const many = Array.from({ length: 400 }, (_, index) => lookOf(`agent-${index}`));
    expect(new Set(many.map(({ outfit }) => outfit)).size).toBe(OUTFITS.length);
    expect(new Set(many.map(({ style }) => style)).size).toBe(HAIRSTYLES.length);
  });
});

describe("body", () => {
  it("is one skin for every look, held by existing bones and standing on the floor", () => {
    const bones = Object.keys(JOINTS).length;
    for (let index = 0; index < 24; index += 1) {
      const geometry = buildPerson(lookOf(`agent-${index}`), COLORS);
      const skin = geometry.getAttribute("skinIndex");
      const weight = geometry.getAttribute("skinWeight");
      for (let vertex = 0; vertex < skin.count; vertex += 97) {
        expect(skin.getX(vertex)).toBeLessThan(bones);
        expect(weight.getX(vertex) + weight.getY(vertex)).toBeCloseTo(1);
      }
      geometry.computeBoundingBox();
      expect(geometry.boundingBox!.min.y).toBeGreaterThan(-0.03);
      expect(geometry.boundingBox!.max.y).toBeLessThan(1.7);
      // Light enough for a whole team on a laptop.
      expect(geometry.index!.count / 3).toBeLessThan(16_000);
    }
  });

  it("has every joint where its place says", () => {
    const { bones } = createSkeleton();
    for (const [name, { at }] of Object.entries(JOINTS)) {
      const position = bones[name as keyof typeof bones].matrixWorld.elements;
      expect([position[12], position[13], position[14]].map((value) => Number(value!.toFixed(4)))).toEqual(at.map((value) => Number(value.toFixed(4))));
    }
  });
});

describe("poses", () => {
  it("are finite and within reach for everything a figure does", () => {
    const pose = createPose();
    for (const posture of POSTURES) {
      for (const seat of [0, 0.36]) {
        for (let time = 0; time < 60; time += 0.37) {
          poseFor(pose, view(posture, { seat, odometer: time, carriesCup: time % 2 > 1 }), time);
          for (const key of POSE_KEYS) expect(Math.abs(pose[key]), `${posture} ${key}`).toBeLessThan(3.3);
        }
      }
    }
  });

  it("put one foot before the other by the ground covered, not by the clock", () => {
    const [a, b] = [createPose(), createPose()];
    poseFor(a, view("walk", { odometer: 0.3 }), 1);
    poseFor(b, view("walk", { odometer: 0.3 }), 99);
    expect(a.legLeft).toBe(b.legLeft);
    expect(Math.sign(a.legLeft)).toBe(-Math.sign(a.legRight));
  });

  it("blend equally fast at any frame rate", () => {
    const target = createPose();
    poseFor(target, view("raise"), 1);
    const [slow, fast] = [createPose(), createPose()];
    for (let frame = 0; frame < 24; frame += 1) blendPose(slow, target, 1 / 24);
    for (let frame = 0; frame < 144; frame += 1) blendPose(fast, target, 1 / 144);
    for (const key of POSE_KEYS) expect(slow[key]).toBeCloseTo(fast[key], 3);
  });
});

describe("walls", () => {
  it("stand aside only while they are between the camera and the rooms", () => {
    expect(hidesRooms({ x: 0, z: 1 }, { x: 0, z: 10 })).toBe(true);
    expect(hidesRooms({ x: 0, z: -1 }, { x: 0, z: 10 })).toBe(false);
    expect(hidesRooms({ x: -1, z: 0 }, { x: 0.3, z: 10 })).toBe(false);
  });

  it("of glass stand aside only for a close look at what is behind them", () => {
    const camera = { x: 0, y: 6, z: 9 };
    expect(hidesPlace({ x: 0, z: 4 }, { x: 0, z: 0 }, camera)).toBe(true);
    expect(hidesPlace({ x: 0, z: -4 }, { x: 0, z: 0 }, camera)).toBe(false);
    expect(hidesPlace({ x: 0, z: 4 }, { x: 0, z: 0 }, { x: 0, y: 26, z: 28 })).toBe(false);
  });
});
