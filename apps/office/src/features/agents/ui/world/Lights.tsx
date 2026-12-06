"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { DirectionalLight } from "three";
import type { Floorplan } from "../../world/floorplan";
import { setLook } from "./renderer";

/** React Three Fiber sets its own tone mapping before the first frame; this one counts. */
function Look({ dark }: { dark: boolean }) {
  const renderer = useThree((state) => state.gl);
  useLayoutEffect(() => setLook(renderer, dark), [renderer, dark]);
  return null;
}

interface LightsProps {
  plan: Floorplan;
  dark: boolean;
}

/** Frames in which the shadow map is drawn after a change; then it stands. */
const SHADOW_FRAMES = 6;

/**
 * One low sun with soft shadows; at night a cool moon, and the lamps carry the rooms. Only walls and furniture throw
 * shadows and they never move, so the shadow map is drawn at the start and kept.
 */
export function Lights({ plan, dark }: LightsProps) {
  const sun = useRef<DirectionalLight>(null);
  const pending = useRef(SHADOW_FRAMES);
  const reach = Math.max(plan.bounds.maxX - plan.bounds.minX, plan.bounds.maxZ - plan.bounds.minZ) / 2 + 2;
  const centerX = (plan.bounds.minX + plan.bounds.maxX) / 2;
  const centerZ = (plan.bounds.minZ + plan.bounds.maxZ) / 2;
  useEffect(() => {
    pending.current = SHADOW_FRAMES;
  }, [plan, dark]);
  useFrame(() => {
    if (!sun.current || pending.current <= 0) return;
    sun.current.shadow.autoUpdate = false;
    sun.current.shadow.needsUpdate = true;
    pending.current -= 1;
  });
  return (
    <>
      <Look dark={dark} />
      <hemisphereLight args={dark ? ["#b4a7b4", "#8a6748", 1.95] : ["#fffaf2", "#e0c8a6", 2.15]} />
      <directionalLight
        ref={sun}
        key={reach}
        position={[centerX - 11, 17, centerZ + 7]}
        target-position={[centerX, 0, centerZ]}
        color={dark ? "#b7c2ea" : "#ffe2b8"}
        intensity={dark ? 0.85 : 1.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-near={1}
        shadow-camera-far={60}
        shadow-bias={-0.0005}
        shadow-normalBias={0.04}
      />
    </>
  );
}
