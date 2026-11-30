"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CameraControls, CameraControlsImpl } from "@react-three/drei";
import { Box3, type PerspectiveCamera, Vector3 } from "three";
import type { Floorplan } from "../../world/floorplan";
import type { Vec2 } from "../../world/geometry";
import type { OfficeSimulation } from "../../world/simulation";

/** What the buttons and keys around the scene can do with the camera. */
export interface CameraApi {
  overview: () => void;
  /** Closer (positive) or further away. */
  zoom: (amount: number) => void;
  /** Around the office, in radians. */
  turn: (angle: number) => void;
  /** Over the floor, in shares of what is in view. */
  move: (right: number, forward: number) => void;
  flyTo: (place: Vec2) => void;
}

/** Where the camera looks, from the controls in the scene's state. */
export function lookedAt(controls: unknown, out: Vector3): Vector3 {
  return controls instanceof CameraControlsImpl ? controls.getTarget(out) : out.setScalar(0);
}

const { ACTION } = CameraControlsImpl;

/** From the office to the camera, as angles. */
const AZIMUTH = 0.22;
const POLAR = 0.86;
const CLOSE = { distance: 11, polar: 1.02, height: 0.55 };
const FOLLOW = { distance: 8, polar: 1.06, height: 0.8 };
const LIMITS = { minDistance: 3.5, minPolar: 0.12, maxPolar: 1.32 };

interface CameraRigProps {
  simulation: OfficeSimulation;
  /** The agent to stay with, or null. */
  followId: string | null;
  reducedMotion: boolean;
  api: RefObject<CameraApi | null>;
}

/** How far away the camera must be so that the whole honeycomb is in view. */
function overviewDistance(plan: Floorplan, center: Vector3, fov: number, aspect: number): number {
  const view = new Vector3().setFromSphericalCoords(1, POLAR, AZIMUTH);
  const right = new Vector3(0, 1, 0).cross(view).normalize();
  const up = view.clone().cross(right);
  const tan = Math.tan((fov * Math.PI) / 360);
  return (
    plan.walls
      .flatMap(({ from }) => [0, 2.4].map((height) => new Vector3(from.x, height, from.z).sub(center)))
      .reduce((needed, offset) => Math.max(needed, Math.abs(offset.dot(right)) / (tan * aspect) + offset.dot(view), Math.abs(offset.dot(up)) / tan + offset.dot(view)), CLOSE.distance) * 1.02
  );
}

/**
 * A camera like on a map: drag to move, right drag or two fingers to turn, wheel or pinch to zoom to where one points,
 * double click to fly there. It glides to a stop and stays over the office. A selected agent is followed until somebody
 * takes the camera over.
 */
export function CameraRig({ simulation, followId, reducedMotion, api }: CameraRigProps) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const size = useThree((state) => state.size);
  const controls = useRef<CameraControlsImpl>(null);
  const following = useRef(false);
  const { plan } = simulation;
  const center = useMemo(() => new Vector3((plan.bounds.minX + plan.bounds.maxX) / 2, 0.4, (plan.bounds.minZ + plan.bounds.maxZ) / 2), [plan]);
  const far = useMemo(() => overviewDistance(plan, center, camera.fov, size.width / Math.max(1, size.height)), [plan, center, camera, size.width, size.height]);
  const glide = !reducedMotion;

  useEffect(() => {
    const rig = controls.current;
    if (!rig) return;
    // Dragging moves over the floor instead of lifting the camera.
    rig.mouseButtons.left = ACTION.SCREEN_PAN;
    rig.mouseButtons.right = ACTION.ROTATE;
    rig.mouseButtons.middle = ACTION.ROTATE;
    rig.mouseButtons.wheel = ACTION.DOLLY;
    rig.touches.one = ACTION.TOUCH_SCREEN_PAN;
    rig.touches.two = ACTION.TOUCH_DOLLY_ROTATE;
    rig.touches.three = ACTION.TOUCH_ROTATE;
    rig.dollyToCursor = true;
    rig.smoothTime = glide ? 0.28 : 0;
    rig.draggingSmoothTime = glide ? 0.09 : 0;
    rig.dollySpeed = 0.7;
    rig.azimuthRotateSpeed = 0.55;
    rig.polarRotateSpeed = 0.45;
    rig.minPolarAngle = LIMITS.minPolar;
    rig.maxPolarAngle = LIMITS.maxPolar;
    rig.minDistance = LIMITS.minDistance;
  }, [glide]);

  useEffect(() => {
    const rig = controls.current;
    if (!rig) return;
    rig.maxDistance = far * 1.35;
    rig.setBoundary(new Box3(new Vector3(plan.bounds.minX, 0, plan.bounds.minZ), new Vector3(plan.bounds.maxX, 1.6, plan.bounds.maxZ)));
  }, [plan, far]);

  // The whole office at the start, and again when its shape or the window changes while nothing is followed.
  const started = useRef(false);
  useEffect(() => {
    const rig = controls.current;
    if (!rig || following.current) return;
    void rig.moveTo(center.x, center.y, center.z, started.current && glide);
    void rig.rotateTo(AZIMUTH, POLAR, started.current && glide);
    void rig.dollyTo(far, started.current && glide);
    started.current = true;
  }, [center, far, glide]);

  useEffect(() => {
    const rig = controls.current;
    if (!rig) return;
    const wasFollowing = following.current;
    following.current = followId !== null;
    if (!followId) {
      // Nobody took the camera over: back to the whole office.
      if (wasFollowing) api.current?.overview();
      return;
    }
    void rig.dollyTo(FOLLOW.distance, glide);
    void rig.rotatePolarTo(FOLLOW.polar, glide);
  }, [followId, glide, api]);

  useImperativeHandle(
    api,
    (): CameraApi => ({
      overview: () => {
        const rig = controls.current;
        if (!rig) return;
        following.current = false;
        rig.normalizeRotations();
        void rig.moveTo(center.x, center.y, center.z, glide);
        void rig.rotateTo(AZIMUTH, POLAR, glide);
        void rig.dollyTo(far, glide);
      },
      zoom: (amount) => void controls.current?.dolly((controls.current.distance * amount) / 3, glide),
      turn: (angle) => void controls.current?.rotate(angle, 0, glide),
      move: (right, forward) => {
        const rig = controls.current;
        if (!rig) return;
        following.current = false;
        void rig.truck(right * rig.distance * 0.2, 0, glide);
        void rig.forward(forward * rig.distance * 0.2, glide);
      },
      flyTo: ({ x, z }) => {
        const rig = controls.current;
        if (!rig) return;
        following.current = false;
        void rig.moveTo(x, CLOSE.height, z, glide);
        void rig.dollyTo(Math.min(CLOSE.distance, rig.distance), glide);
        void rig.rotatePolarTo(CLOSE.polar, glide);
      },
    }),
    [center, far, glide],
  );

  useFrame(() => {
    if (!following.current || !followId) return;
    const view = simulation.view(followId);
    if (view) void controls.current?.moveTo(view.position.x, FOLLOW.height, view.position.z, glide);
  }, -2);

  return (
    <CameraControls
      ref={controls}
      makeDefault
      onControlStart={() => {
        following.current = false;
      }}
    />
  );
}
