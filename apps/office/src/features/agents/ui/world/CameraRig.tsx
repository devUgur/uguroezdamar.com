"use client";

import { useEffect, useMemo, useRef, type ComponentRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { type PerspectiveCamera, Vector3 } from "three";
import type { Floorplan } from "../../world/floorplan";
import type { Vec2 } from "../../world/geometry";

/** From the office to the camera. */
export const VIEW = new Vector3(0.2, 0.86, 0.9).normalize();
const FOCUS_DISTANCE = 13;

interface CameraRigProps {
  plan: Floorplan;
  /** The place to look at closely, or null for the whole office. */
  focus: Vec2 | null;
  reducedMotion: boolean;
}

/** How far away the camera must be so that every corner of the office is in view. */
function fitDistance(plan: Floorplan, target: Vector3, camera: PerspectiveCamera, aspect: number): number {
  const right = new Vector3(0, 1, 0).cross(VIEW).normalize();
  const up = VIEW.clone().cross(right);
  const tan = Math.tan((camera.fov * Math.PI) / 360);
  const { minX, maxX, minZ, maxZ } = plan.bounds;
  let needed = FOCUS_DISTANCE;
  // The corners of the honeycomb, not of its bounding box: nothing stands in the box's corners.
  const points = plan.walls.flatMap((wall) => [wall.from, wall.to]).filter(({ x, z }) => x >= minX - 1 && x <= maxX + 1 && z >= minZ - 1 && z <= maxZ + 1);
  for (const point of points) {
    for (const height of [0, 2.2]) {
      const offset = new Vector3(point.x, height, point.z).sub(target);
      const depth = offset.dot(VIEW);
      needed = Math.max(needed, Math.abs(offset.dot(right)) / (tan * aspect) + depth, Math.abs(offset.dot(up)) / tan + depth);
    }
  }
  return needed * 1.03;
}

/**
 * Shows the whole office, or the room of the selected agent. A change of focus is flown; as soon as somebody turns or
 * zooms, the camera is theirs until the next selection.
 */
export function CameraRig({ plan, focus, reducedMotion }: CameraRigProps) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const size = useThree((state) => state.size);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const flying = useRef(true);
  const placed = useRef(false);
  const center = useMemo(() => new Vector3((plan.bounds.minX + plan.bounds.maxX) / 2, 0, (plan.bounds.minZ + plan.bounds.maxZ) / 2), [plan]);
  const focusX = focus?.x;
  const focusZ = focus?.z;

  const goal = useMemo(() => {
    const close = focusX !== undefined && focusZ !== undefined;
    const target = close ? new Vector3(focusX, 0.6, focusZ) : center;
    return { target, distance: close ? FOCUS_DISTANCE : fitDistance(plan, center, camera, size.width / Math.max(1, size.height)) };
  }, [plan, center, focusX, focusZ, camera, size.width, size.height]);

  useEffect(() => {
    flying.current = true;
  }, [goal]);

  useFrame((_, delta) => {
    const orbit = controls.current;
    if (!orbit || !flying.current) return;
    const share = placed.current && !reducedMotion ? 1 - Math.exp(-4 * Math.min(delta, 0.1)) : 1;
    const direction = placed.current ? camera.position.clone().sub(orbit.target).normalize() : VIEW.clone();
    const distance = placed.current ? camera.position.distanceTo(orbit.target) : goal.distance;
    const next = distance + (goal.distance - distance) * share;
    orbit.target.lerp(goal.target, share);
    camera.position.copy(orbit.target).addScaledVector(direction, next);
    placed.current = true;
    orbit.update();
    if (orbit.target.distanceTo(goal.target) < 0.01 && Math.abs(next - goal.distance) < 0.02) flying.current = false;
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping={!reducedMotion}
      enablePan={false}
      minDistance={6}
      maxDistance={90}
      minPolarAngle={0.2}
      maxPolarAngle={1.25}
      minAzimuthAngle={-0.75}
      maxAzimuthAngle={1.15}
      onStart={() => {
        flying.current = false;
      }}
    />
  );
}
