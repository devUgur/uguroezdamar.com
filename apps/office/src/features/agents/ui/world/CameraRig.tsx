"use client";

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CameraControls, CameraControlsImpl } from "@react-three/drei";
import { Box3, type PerspectiveCamera, Vector3 } from "three";
import type { Vec2 } from "../../world/geometry";
import type { OfficeSimulation } from "../../world/simulation";
import { AZIMUTH, faceSide, near, NO_INSETS, overviewDistance, POLAR, shortestTurn, type Insets } from "./framing";

/** How keys push the camera, each from -1 to 1. */
export interface Drive {
  right: number;
  forward: number;
  turn: number;
  zoom: number;
}

/** What the buttons and keys around the scene can do with the camera. */
export interface CameraApi {
  overview: () => void;
  /** Closer (positive) or further away. */
  zoom: (amount: number) => void;
  /** Around the office, in radians. */
  turn: (angle: number) => void;
  /** Keeps pushing until the next call. */
  drive: (drive: Drive) => void;
  flyTo: (place: Vec2) => void;
  /** Looks somebody in the face and stays with them. */
  face: (id: string) => void;
}

/** Where the camera looks, from the controls in the scene's state. */
export function lookedAt(controls: unknown, out: Vector3): Vector3 {
  return controls instanceof CameraControlsImpl ? controls.getTarget(out) : out.setScalar(0);
}

const { ACTION } = CameraControlsImpl;
const PANS = ACTION.SCREEN_PAN | ACTION.TRUCK | ACTION.TOUCH_SCREEN_PAN | ACTION.TOUCH_TRUCK;

/** Distance, angle and height of the target: close to a place, and close to a face. */
const CLOSE = { distance: 11, polar: 1.0, height: 0.55 };
const FACE = { distance: 5.6, polar: 1.16, standing: 1.02, sitting: 0.86 };
const LIMITS = { minDistance: 2.6, minPolar: 0.12, maxPolar: 1.36 };
/** Seconds until a movement has settled: a hand on the mouse is answered at once, a flight takes its time. */
const SMOOTH = { hand: 0.22, drag: 0.08, flight: 0.5 };
/** Speeds of the keys: shares of the distance, radians and zoom per second. */
const SPEED = { move: 0.75, turn: 1.5, zoom: 1.1 };
/** So far somebody may turn before the camera goes along, in radians. */
const TURN_TOLERANCE = 0.22;
const AT_REST: Drive = { right: 0, forward: 0, turn: 0, zoom: 0 };

interface CameraRigProps {
  simulation: OfficeSimulation;
  /** The agent to stay with, or null. */
  followId: string | null;
  /** Whether a selection moves the camera at all; off, it stays where it is (Settings → Darstellung). */
  follow: boolean;
  reducedMotion: boolean;
  api: RefObject<CameraApi | null>;
  insets: RefObject<Insets>;
}

/**
 * A camera like on a map: drag to move, right drag or two fingers to turn, wheel or pinch to zoom to where one points,
 * double click to fly there. Who is selected is looked in the face and followed until somebody moves the picture away,
 * unless following is switched off; turning and zooming keep them in view. The picture fills the whole stage; what lies
 * over it only moves the middle.
 */
export function CameraRig({ simulation, followId, follow, reducedMotion, api, insets }: CameraRigProps) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const size = useThree((state) => state.size);
  const controls = useRef<CameraControlsImpl>(null);
  const following = useRef<string | null>(null);
  /** The camera turns to the face on its own; off as soon as somebody turns it. */
  const facing = useRef(false);
  /** On which side of the face the camera stands, and the direction it was last sent to. */
  const side = useRef(0);
  const sent = useRef<number | null>(null);
  /** The whole office is in view and nobody moved the camera since. */
  const home = useRef(true);
  const shown = useRef<Insets>(NO_INSETS);
  const fitted = useRef<Insets>(NO_INSETS);
  const pushed = useRef<Drive>(AT_REST);
  const push = useRef<Drive>({ ...AT_REST });
  const { plan } = simulation;
  const center = useMemo(() => new Vector3((plan.bounds.minX + plan.bounds.maxX) / 2, 0.4, (plan.bounds.minZ + plan.bounds.maxZ) / 2), [plan]);
  const glide = !reducedMotion;

  /** The distance for the whole office as things are now; the furthest one may go follows from it. */
  const fit = useCallback(() => {
    fitted.current = { ...insets.current };
    const distance = overviewDistance(plan, center, camera.fov, size, insets.current);
    if (controls.current) controls.current.maxDistance = distance * 1.35;
    return distance;
  }, [plan, center, camera, size, insets]);

  /** A flight of its own: slower than what the hand does, and no longer with anybody. */
  const take = useCallback(
    (flight: boolean) => {
      const rig = controls.current;
      if (!rig) return null;
      rig.smoothTime = glide ? (flight ? SMOOTH.flight : SMOOTH.hand) : 0;
      following.current = null;
      facing.current = false;
      home.current = false;
      rig.dollyToCursor = true;
      return rig;
    },
    [glide],
  );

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
    rig.smoothTime = glide ? SMOOTH.hand : 0;
    rig.draggingSmoothTime = glide ? SMOOTH.drag : 0;
    rig.dollySpeed = 0.6;
    rig.azimuthRotateSpeed = 0.5;
    rig.polarRotateSpeed = 0.4;
    rig.minPolarAngle = LIMITS.minPolar;
    rig.maxPolarAngle = LIMITS.maxPolar;
    rig.minDistance = LIMITS.minDistance;
  }, [glide]);

  useEffect(() => {
    controls.current?.setBoundary(new Box3(new Vector3(plan.bounds.minX, 0, plan.bounds.minZ), new Vector3(plan.bounds.maxX, 1.6, plan.bounds.maxZ)));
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

  const commands = useMemo(
    (): CameraApi => ({
      overview: () => {
        const rig = take(true);
        if (!rig) return;
        home.current = true;
        void rig.moveTo(center.x, center.y, center.z, glide);
        void rig.rotateTo(shortestTurn(rig.azimuthAngle, AZIMUTH), POLAR, glide);
        void rig.dollyTo(fit(), glide);
      },
      zoom: (amount) => {
        home.current = false;
        void controls.current?.dolly((controls.current.distance * amount) / 3, glide);
      },
      turn: (angle) => {
        home.current = false;
        facing.current = false;
        void controls.current?.rotate(angle, 0, glide);
      },
      drive: (next) => {
        pushed.current = next;
        if (next.right || next.forward) take(false);
        if (next.turn || next.zoom) home.current = facing.current = false;
      },
      flyTo: ({ x, z }) => {
        const rig = take(true);
        if (!rig) return;
        void rig.moveTo(x, CLOSE.height, z, glide);
        void rig.dollyTo(Math.min(CLOSE.distance, rig.distance), glide);
        void rig.rotatePolarTo(CLOSE.polar, glide);
      },
      face: (id) => {
        const rig = take(true);
        if (!rig) return;
        following.current = id;
        facing.current = true;
        // Zooming to the pointer would pull the picture away from who is followed.
        rig.dollyToCursor = false;
        sent.current = null;
        side.current = faceSide(simulation.view(id)?.yaw ?? 0, rig.azimuthAngle);
        void rig.dollyTo(FACE.distance, glide);
        void rig.rotatePolarTo(FACE.polar, glide);
      },
    }),
    [center, fit, glide, take, simulation],
  );
  useImperativeHandle(api, () => commands, [commands]);

  const followed = useRef(follow);
  useEffect(() => {
    const switchedOff = followed.current && !follow;
    followed.current = follow;
    if (!follow) {
      // Switched off while somebody is followed: the camera lets go where it is, it does not fly anywhere. Later, a
      // selection leaves it alone; "Hinsehen und folgen" still flies, and that is not undone here.
      if (switchedOff && following.current) take(false);
      return;
    }
    if (followId) commands.face(followId);
    // Nobody took the camera over: back to the whole office.
    else if (following.current) commands.overview();
  }, [followId, follow, commands, take]);

  // The middle of the picture glides to the middle of its free part.
  useFrame((_, delta) => {
    const rig = controls.current;
    if (!rig) return;
    const { top, left, right } = insets.current;
    const share = glide ? 1 - Math.exp(-Math.min(delta, 0.1) * 12) : 1;
    const next = { top: near(shown.current.top, top, share), left: near(shown.current.left, left, share), right: near(shown.current.right, right, share) };
    shown.current = next;
    const [x, y] = [(next.right - next.left) / 2, -next.top / 2];
    const view = camera.view;
    if (!view?.enabled || view.offsetX !== x || view.offsetY !== y || view.fullWidth !== size.width || view.fullHeight !== size.height) {
      camera.setViewOffset(size.width, size.height, x, y, size.width, size.height);
      // Zooming to the pointer counts from the same middle.
      rig.setViewport(-x, y, size.width, size.height);
    }
    const was = fitted.current;
    if (home.current && (Math.abs(was.right - right) > 1 || Math.abs(was.left - left) > 1 || was.top !== top)) void rig.dollyTo(fit(), glide);
  }, -2);

  // Held keys push, softly at both ends.
  useFrame((_, delta) => {
    const rig = controls.current;
    if (!rig) return;
    const time = Math.min(delta, 0.1);
    const share = 1 - Math.exp(-time * 9);
    const now = push.current;
    for (const key of ["right", "forward", "turn", "zoom"] as const) {
      now[key] += (pushed.current[key] - now[key]) * share;
      if (Math.abs(now[key]) < 0.002) now[key] = 0;
    }
    if (now.right) void rig.truck(now.right * rig.distance * SPEED.move * time, 0, false);
    if (now.forward) void rig.forward(now.forward * rig.distance * SPEED.move * time, false);
    if (now.turn) void rig.rotate(now.turn * SPEED.turn * time, 0, false);
    if (now.zoom) void rig.dolly(now.zoom * rig.distance * SPEED.zoom * time, false);
  }, -2);

  useFrame(() => {
    const id = following.current;
    const view = id ? simulation.view(id) : null;
    if (!id || !view) return;
    const seated = view.seat > 0;
    void controls.current?.moveTo(view.position.x, seated ? FACE.sitting : FACE.standing, view.position.z, glide);
    // On the way the camera only goes along; at a place it follows the look, but not every turn of the head.
    const rig = controls.current;
    if (!rig || !facing.current || (view.posture === "walk" && sent.current !== null)) return;
    const wanted = view.yaw + side.current;
    if (sent.current !== null && Math.abs(shortestTurn(sent.current, wanted) - sent.current) < TURN_TOLERANCE) return;
    sent.current = wanted;
    void rig.rotateAzimuthTo(shortestTurn(rig.azimuthAngle, wanted), glide);
  }, -2);

  return (
    <CameraControls
      ref={controls}
      makeDefault
      onControlStart={() => {
        const rig = controls.current;
        if (!rig) return;
        home.current = facing.current = false;
        rig.smoothTime = glide ? SMOOTH.hand : 0;
        if (rig.currentAction & PANS) take(false);
      }}
      onControl={() => {
        home.current = false;
      }}
    />
  );
}
