"use client";

import { useEffect, useMemo, useRef, type ComponentRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { type PerspectiveCamera, Vector3 } from "three";
import type { Floorplan } from "../../world/floorplan";
import type { OfficeSimulation } from "../../world/simulation";

/** From the office to the camera. */
export const VIEW = new Vector3(0.2, 0.86, 0.9).normalize();
const FOLLOW_DISTANCE = 12;
const FOLLOW_HEIGHT = 0.8;
const HEIGHTS = [0, 2.4];

interface CameraRigProps {
  simulation: OfficeSimulation;
  /** The agent to look at closely, or null for the whole office. */
  followId: string | null;
  reducedMotion: boolean;
}

/** How far away the camera must be so that every corner of the honeycomb is in view. */
function fitDistance(plan: Floorplan, target: Vector3, fov: number, aspect: number): number {
  const right = new Vector3(0, 1, 0).cross(VIEW).normalize();
  const up = VIEW.clone().cross(right);
  const tan = Math.tan((fov * Math.PI) / 360);
  let needed = FOLLOW_DISTANCE;
  for (const { x, z } of plan.walls.map((wall) => wall.from)) {
    for (const height of HEIGHTS) {
      const offset = new Vector3(x, height, z).sub(target);
      const depth = offset.dot(VIEW);
      needed = Math.max(needed, Math.abs(offset.dot(right)) / (tan * aspect) + depth, Math.abs(offset.dot(up)) / tan + depth);
    }
  }
  return needed * 1.03;
}

/**
 * Shows the whole office, or stays with the selected agent wherever it goes. The distance is flown to once; as soon as
 * somebody zooms or turns, it is theirs until the next selection.
 */
export function CameraRig({ simulation, followId, reducedMotion }: CameraRigProps) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const size = useThree((state) => state.size);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const zooming = useRef(true);
  const placed = useRef(false);
  const goal = useMemo(() => new Vector3(), []);
  const { plan } = simulation;
  const center = useMemo(() => new Vector3((plan.bounds.minX + plan.bounds.maxX) / 2, 0, (plan.bounds.minZ + plan.bounds.maxZ) / 2), [plan]);
  const overview = useMemo(() => fitDistance(plan, center, camera.fov, size.width / Math.max(1, size.height)), [plan, center, camera, size.width, size.height]);

  useEffect(() => {
    zooming.current = true;
  }, [followId, overview]);

  useFrame((_, delta) => {
    const orbit = controls.current;
    if (!orbit) return;
    const figure = followId ? simulation.view(followId) : null;
    if (figure) goal.set(figure.position.x, FOLLOW_HEIGHT, figure.position.z);
    else goal.copy(center);
    const wanted = figure ? FOLLOW_DISTANCE : overview;
    const share = placed.current && !reducedMotion ? 1 - Math.exp(-4 * Math.min(delta, 0.1)) : 1;
    const arm = placed.current ? camera.position.clone().sub(orbit.target) : VIEW.clone().multiplyScalar(wanted);
    if (zooming.current) {
      const length = arm.length() + (wanted - arm.length()) * share;
      arm.setLength(length);
      zooming.current = Math.abs(length - wanted) > 0.02;
    }
    orbit.target.lerp(goal, share);
    camera.position.copy(orbit.target).add(arm);
    placed.current = true;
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
        zooming.current = false;
      }}
    />
  );
}
