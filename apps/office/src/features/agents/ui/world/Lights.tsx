"use client";

import { useEffect, useLayoutEffect } from "react";
import { useThree } from "@react-three/fiber";
import { PMREMGenerator, WebGPURenderer } from "three/webgpu";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Floorplan } from "../../world/floorplan";
import { setLook } from "./renderer";

/** Soft light from all around, for reflections and shaded sides. */
function Surroundings({ intensity }: { intensity: number }) {
  const renderer: unknown = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    if (!(renderer instanceof WebGPURenderer)) return;
    const generator = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const target = generator.fromScene(room, 0.04);
    scene.environment = target.texture;
    return () => {
      scene.environment = null;
      target.dispose();
      room.dispose();
      generator.dispose();
    };
  }, [renderer, scene]);
  useEffect(() => {
    scene.environmentIntensity = intensity;
  }, [scene, intensity]);
  return null;
}

interface LightsProps {
  plan: Floorplan;
  dark: boolean;
}

/** React Three Fiber sets its own tone mapping before the first frame; this one counts. */
function Look({ dark }: { dark: boolean }) {
  const renderer = useThree((state) => state.gl);
  useLayoutEffect(() => setLook(renderer, dark), [renderer, dark]);
  return null;
}

/** One sun with soft shadows over the whole office; at night it is a cool moon and the screens carry the room. */
export function Lights({ plan, dark }: LightsProps) {
  const reach = Math.max(plan.bounds.maxX - plan.bounds.minX, plan.bounds.maxZ - plan.bounds.minZ) / 2 + 2;
  const centerX = (plan.bounds.minX + plan.bounds.maxX) / 2;
  const centerZ = (plan.bounds.minZ + plan.bounds.maxZ) / 2;
  return (
    <>
      <Look dark={dark} />
      <Surroundings intensity={dark ? 0.4 : 0.32} />
      <hemisphereLight args={dark ? ["#8fa3c8", "#2a2723", 0.9] : ["#ffffff", "#b9a88c", 0.55]} />
      <directionalLight
        key={reach}
        position={[centerX - 9, 20, centerZ + 8]}
        target-position={[centerX, 0, centerZ]}
        color={dark ? "#b9c8ee" : "#fff1dc"}
        intensity={dark ? 1.3 : 2.4}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-near={1}
        shadow-camera-far={60}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
    </>
  );
}
