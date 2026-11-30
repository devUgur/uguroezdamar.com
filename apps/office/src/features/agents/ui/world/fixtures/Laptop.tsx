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
  activity: Activity;
  colors: WorldColors;
}

const BASE = [box("metal", [0.36, 0.018, 0.25], [0, 0.009, 0], { bevel: 0.008 }), box("dark", [0.31, 0.004, 0.12], [0, 0.019, -0.03]), box("dark", [0.1, 0.004, 0.06], [0, 0.019, 0.08])];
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

/** Opens when its owner has sat down, closes when it leaves; the screen shows work, a question or an error. */
export function Laptop({ fixture, simulation, activity, colors }: LaptopProps) {
  const lid = useRef<Group>(null);
  const texture = useMemo(() => codeTexture(colors.world.visor, colors.world.screen), [colors]);
  const items = useMemo(() => ({ base: [{ parts: BASE, color: (slot: string) => (slot === "dark" ? colors.world.dark : colors.world.metal) }], lid: [{ parts: LID, color: () => colors.world.metal }] }), [colors]);
  const screen = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  useEffect(() => () => texture.dispose(), [texture]);
  useEffect(() => () => screen.dispose(), [screen]);
  useEffect(() => {
    screen.map = activity === "working" ? texture : null;
    screen.color.set(0xffffff);
    if (activity === "waiting") screen.color.copy(colors.world.attention);
    if (activity === "error") screen.color.copy(colors.app.destructive);
    screen.needsUpdate = true;
  }, [screen, texture, activity, colors]);

  useFrame((_, delta) => {
    if (!lid.current || !fixture.ownerId) return;
    const open = activity !== "idle" && simulation.isAtDesk(fixture.ownerId);
    const share = 1 - Math.exp(-6 * Math.min(delta, 0.1));
    lid.current.rotation.x += ((open ? OPEN : CLOSED) - lid.current.rotation.x) * share;
    if (activity === "working") texture.offset.y = (texture.offset.y - delta * 0.12) % 1;
  });

  return (
    <group position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw, 0]}>
      <Baked items={items.base} />
      <group ref={lid} position={[0, 0.02, -0.12]} rotation={[CLOSED, 0, 0]}>
        <Baked items={items.lid} />
        <mesh position={[0, 0.118, 0.0075]} material={screen}>
          <planeGeometry args={[0.33, 0.205]} />
        </mesh>
      </group>
    </group>
  );
}
