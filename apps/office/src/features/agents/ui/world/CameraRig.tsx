"use client";

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CameraControls, CameraControlsImpl } from "@react-three/drei";
import { Box3, type PerspectiveCamera, Vector3 } from "three";
import type { Vec2 } from "../../world/geometry";
import type { OfficeSimulation } from "../../world/simulation";
import { AZIMUTH, near, overviewDistance, POLAR, type Insets } from "./framing";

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

/** Distance, angle and height of the target, close to a place and close to somebody. */
const CLOSE = { distance: 11, polar: 1.02, height: 0.55 };
const FOLLOW = { distance: 8, polar: 1.06, height: 0.8 };
const LIMITS = { minDistance: 3.5, minPolar: 0.12, maxPolar: 1.32 };

interface CameraRigProps {
  simulation: OfficeSimulation;
  /** The agent to stay with, or null. */
  followId: string | null;
  reducedMotion: boolean;
  api: RefObject<CameraApi | null>;
  insets: RefObject<Insets>;
}

/**
 * A camera like on a map: drag to move, right drag or two fingers to turn, wheel or pinch to zoom to where one points,
 * double click to fly there. It glides to a stop and stays over the office. A selected agent is followed until somebody
 * takes the camera over. The picture fills the whole stage; what lies over it only moves the middle.
 */
export function CameraRig({ simulation, followId, reducedMotion, api, insets }: CameraRigProps) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const size = useThree((state) => state.size);
  const controls = useRef<CameraControlsImpl>(null);
  const following = useRef(false);
  /** The whole office is in view and nobody moved the camera since. */
  const home = useRef(true);
  const shown = useRef<Insets>({ top: 0, right: 0 });
  const fitted = useRef<Insets>({ top: 0, right: 0 });
  const { plan } = simulation;
  const center = useMemo(() => new Vector3((plan.bounds.minX + plan.bounds.maxX) / 2, 0.4, (plan.bounds.minZ + plan.bounds.maxZ) / 2), [plan]);
  /** The distance for the whole office as things are now; the furthest one may go follows from it. */
  const fit = useCallback(() => {
    fitted.current = { ...insets.current };
    const distance = overviewDistance(plan, center, camera.fov, size, insets.current);
    if (controls.current) controls.current.maxDistance = distance * 1.35;
    return distance;
  }, [plan, center, camera, size, insets]);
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
    rig.setBoundary(new Box3(new Vector3(plan.bounds.minX, 0, plan.bounds.minZ), new Vector3(plan.bounds.maxX, 1.6, plan.bounds.maxZ)));
  }, [plan]);

  // The whole office at the start, and again when its shape or the window changes while nothing is followed.
  const started = useRef(false);
  useEffect(() => {
    const rig = controls.current;
    if (!rig) return;
    const far = fit();
    if (following.current || !home.current) return;
    const move = started.current && glide;
    if (!started.current) shown.current = { ...insets.current };
    void rig.moveTo(center.x, center.y, center.z, move);
    void rig.rotateTo(AZIMUTH, POLAR, move);
    void rig.dollyTo(far, move);
    started.current = true;
  }, [center, fit, glide, insets]);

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
    home.current = false;
    void rig.dollyTo(FOLLOW.distance, glide);
    void rig.rotatePolarTo(FOLLOW.polar, glide);
  }, [followId, glide, api]);

  useImperativeHandle(
    api,
    (): CameraApi => ({
      overview: () => {
        const rig = controls.current;
        if (!rig) return;
        const far = fit();
        following.current = false;
        home.current = true;
        rig.normalizeRotations();
        void rig.moveTo(center.x, center.y, center.z, glide);
        void rig.rotateTo(AZIMUTH, POLAR, glide);
        void rig.dollyTo(far, glide);
      },
      zoom: (amount) => {
        home.current = false;
        void controls.current?.dolly((controls.current.distance * amount) / 3, glide);
      },
      turn: (angle) => {
        home.current = false;
        void controls.current?.rotate(angle, 0, glide);
      },
      move: (right, forward) => {
        const rig = controls.current;
        if (!rig) return;
        following.current = false;
        home.current = false;
        void rig.truck(right * rig.distance * 0.2, 0, glide);
        void rig.forward(forward * rig.distance * 0.2, glide);
      },
      flyTo: ({ x, z }) => {
        const rig = controls.current;
        if (!rig) return;
        following.current = false;
        home.current = false;
        void rig.moveTo(x, CLOSE.height, z, glide);
        void rig.dollyTo(Math.min(CLOSE.distance, rig.distance), glide);
        void rig.rotatePolarTo(CLOSE.polar, glide);
      },
    }),
    [center, fit, glide],
  );

  // The middle of the picture glides to the middle of its free part.
  useFrame((_, delta) => {
    const rig = controls.current;
    if (!rig) return;
    const { top, right } = insets.current;
    const share = glide ? 1 - Math.exp(-Math.min(delta, 0.1) * 12) : 1;
    const next = { top: near(shown.current.top, top, share), right: near(shown.current.right, right, share) };
    shown.current = next;
    const view = camera.view;
    if (!view?.enabled || view.offsetX !== next.right / 2 || view.offsetY !== -next.top / 2 || view.fullWidth !== size.width || view.fullHeight !== size.height) {
      camera.setViewOffset(size.width, size.height, next.right / 2, -next.top / 2, size.width, size.height);
      // Zooming to the pointer counts from the same middle.
      rig.setViewport(-next.right / 2, -next.top / 2, size.width, size.height);
    }
    if (home.current && (Math.abs(fitted.current.right - right) > 1 || fitted.current.top !== top)) void rig.dollyTo(fit(), glide);
  }, -2);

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
        home.current = false;
      }}
    />
  );
}
