"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { CanvasTexture, type Color, type Group, MeshBasicMaterial, RepeatWrapping, SRGBColorSpace } from "three";
import type { Fixture } from "../../../world/floorplan";
import { box } from "../../../world/parts";
import { hash } from "../../../world/random";
import type { Activity, OfficeSimulation } from "../../../world/simulation";
import { Baked } from "../Baked";
import type { WorldColors } from "../palette";

interface LaptopProps {
  fixture: Fixture;
  simulation: OfficeSimulation;
  colors: WorldColors;
}

/** The base stands still and belongs to the desk (world/furniture/work.ts); only the lid moves. */
const LID = [box("metal", [0.36, 0.235, 0.012], [0, 0.1175, 0], { bevel: 0.006 })];
const CLOSED = Math.PI / 2 - 0.02;
const OPEN = -0.32;

/** Lines of text of different length: reads as code from any distance, says nothing. */
function codeTexture(screen: Color, ink: Color): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = screen.getStyle();
    context.fillRect(0, 0, 128, 128);
    context.fillStyle = ink.getStyle();
    for (let line = 0; line < 12; line += 1) context.fillRect(8 + Math.floor(hash(`in${line}`) * 4) * 10, 4 + line * 10.66, 22 + hash(`len${line}`) * 60, 4);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapT = RepeatWrapping;
  return texture;
}

/**
 * The screen of a desk's device: it shows work, a question or an error of the one who sits there. Every material is
 * drawn once behind the loading hint, so none has to be compiled when work begins.
 */
export function useDeskScreen(ownerId: string | undefined, simulation: OfficeSimulation, colors: WorldColors) {
  const screens = useMemo((): Record<Activity, MeshBasicMaterial> => {
    const texture = codeTexture(colors.world.ink, colors.world.screen);
    return {
      idle: new MeshBasicMaterial({ color: colors.world.ink }),
      working: new MeshBasicMaterial({ map: texture }),
      waiting: new MeshBasicMaterial({ color: colors.world.warm }),
      error: new MeshBasicMaterial({ color: colors.app.destructive }),
    };
  }, [colors]);
  useEffect(
    () => () => {
      screens.working.map?.dispose();
      for (const material of Object.values(screens)) material.dispose();
    },
    [screens],
  );
  const screen = useRef<{ material: MeshBasicMaterial }>(null);
  const warmUp = useRef(Object.values(screens).length);
  useFrame((_, delta) => {
    if (!ownerId) return;
    const activity = simulation.activityOf(ownerId);
    const wanted = warmUp.current > 0 ? (Object.values(screens)[--warmUp.current] ?? screens.idle) : screens[activity];
    if (screen.current && screen.current.material !== wanted) screen.current.material = wanted;
    const { map } = screens.working;
    if (activity === "working" && map) map.offset.y = (map.offset.y - delta * 0.12) % 1;
  });
  return { screen, idle: screens.idle };
}

/** Opens when its owner has sat down, closes when it leaves. */
export function Laptop({ fixture, simulation, colors }: LaptopProps) {
  const lid = useRef<Group>(null);
  const items = useMemo(() => [{ parts: LID, color: () => colors.world.metal }], [colors]);
  const { screen, idle } = useDeskScreen(fixture.ownerId, simulation, colors);

  useFrame((_, delta) => {
    if (!lid.current || !fixture.ownerId) return;
    const activity = simulation.activityOf(fixture.ownerId);
    const goal = activity !== "idle" && simulation.isAtDesk(fixture.ownerId) ? OPEN : CLOSED;
    const rest = goal - lid.current.rotation.x;
    if (Math.abs(rest) > 0.001) lid.current.rotation.x += rest * (1 - Math.exp(-6 * Math.min(delta, 0.1)));
  });

  return (
    <group position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw, 0]}>
      <group ref={lid} position={[0, 0.02, -0.12]} rotation={[CLOSED, 0, 0]}>
        <Baked items={items} />
        <mesh ref={screen as never} position={[0, 0.118, 0.0075]} material={idle}>
          <planeGeometry args={[0.33, 0.205]} />
        </mesh>
      </group>
    </group>
  );
}
