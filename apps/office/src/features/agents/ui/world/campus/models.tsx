"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { type Color, DoubleSide, type Group, type MeshBasicMaterial } from "three";
import type { LinkState } from "../../../links";
import type { WorldColors } from "../palette";

/** The color of a state, as on the desk signs: working in the dev color, ready in the QA color. */
export function stateColor(colors: WorldColors, state: LinkState): Color {
  if (state === "working") return colors.rooms.dev;
  if (state === "ready") return colors.rooms.qa;
  if (state === "attention") return colors.app.destructive;
  return colors.app["muted-foreground"];
}

interface ModelProps {
  colors: WorldColors;
  state: LinkState;
}

/** A small light on top: it breathes while something runs. */
export function Lamp({ colors, state, y }: ModelProps & { y: number }) {
  const material = useRef<MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (!material.current) return;
    material.current.opacity = state === "working" ? 0.55 + 0.45 * Math.sin(clock.elapsedTime * 5) ** 2 : state === "offline" ? 0.45 : 1;
  });
  return (
    <mesh position={[0, y, 0]}>
      <sphereGeometry args={[0.075, 16, 12]} />
      <meshBasicMaterial ref={material} color={stateColor(colors, state)} transparent />
    </mesh>
  );
}

/** A repository: a big binder in the project's color, its spine towards the building. */
export function Binder({ colors, state, tone }: ModelProps & { tone: Color }) {
  return (
    <group>
      <mesh position={[0, 0.6, 0]} castShadow>
        <boxGeometry args={[0.4, 1.2, 0.82]} />
        <meshLambertMaterial color={tone} />
      </mesh>
      {/* The pages, seen from above. */}
      <mesh position={[0, 1.201, -0.02]}>
        <boxGeometry args={[0.32, 0.004, 0.74]} />
        <meshLambertMaterial color={colors.world.paper} />
      </mesh>
      <mesh position={[0, 0.78, 0.411]}>
        <planeGeometry args={[0.28, 0.5]} />
        <meshLambertMaterial color={colors.world.paper} />
      </mesh>
      <mesh position={[0, 0.25, 0.412]}>
        <circleGeometry args={[0.07, 20]} />
        <meshLambertMaterial color={colors.world.ink} />
      </mesh>
      <Lamp colors={colors} state={state} y={1.35} />
    </group>
  );
}

const SLOTS = [0.25, 0.45, 0.65, 0.85, 1.05, 1.25];

/** A server, a VPS for example: a cabinet whose lights blink while it works. */
export function Cabinet({ colors, state }: ModelProps) {
  const lights = useRef<Group>(null);
  useFrame(({ clock }) => {
    const tick = Math.floor(clock.elapsedTime * 6);
    lights.current?.children.forEach((child, index) => {
      const material = (child as unknown as { material: MeshBasicMaterial }).material;
      const on = state === "working" ? (tick * 7 + index * 3) % 5 < 3 : state !== "offline";
      material.opacity = on ? 1 : 0.15;
    });
  });
  return (
    <group>
      <mesh position={[0, 0.75, 0]} castShadow>
        <boxGeometry args={[0.7, 1.5, 0.62]} />
        <meshLambertMaterial color={colors.world.dark} />
      </mesh>
      {SLOTS.map((y) => (
        <mesh key={y} position={[-0.06, y, 0.312]}>
          <boxGeometry args={[0.46, 0.1, 0.01]} />
          <meshLambertMaterial color={colors.world.metal} />
        </mesh>
      ))}
      <group ref={lights}>
        {SLOTS.map((y) => (
          <mesh key={y} position={[0.25, y, 0.318]}>
            <boxGeometry args={[0.06, 0.035, 0.006]} />
            <meshBasicMaterial color={stateColor(colors, state === "offline" ? "offline" : "ready")} transparent />
          </mesh>
        ))}
      </group>
      <Lamp colors={colors} state={state} y={1.62} />
    </group>
  );
}

/** A computer on a small table: screen and tower. The screen is lit while it is online. */
export function Workstation({ colors, state }: ModelProps) {
  return (
    <group>
      <mesh position={[0, 0.7, 0]} castShadow>
        <boxGeometry args={[1.05, 0.05, 0.55]} />
        <meshLambertMaterial color={colors.world.wood} />
      </mesh>
      {[-0.46, 0.46].map((x) => (
        <mesh key={x} position={[x, 0.34, 0]}>
          <boxGeometry args={[0.05, 0.68, 0.48]} />
          <meshLambertMaterial color={colors.world["wood-dark"]} />
        </mesh>
      ))}
      <mesh position={[-0.1, 1.04, -0.08]} castShadow>
        <boxGeometry args={[0.66, 0.42, 0.04]} />
        <meshLambertMaterial color={colors.world.dark} />
      </mesh>
      <mesh position={[-0.1, 1.04, -0.058]}>
        <planeGeometry args={[0.6, 0.36]} />
        <meshBasicMaterial color={state === "offline" ? colors.world.dark : colors.world.screen} />
      </mesh>
      <mesh position={[-0.1, 0.78, -0.1]}>
        <boxGeometry args={[0.06, 0.12, 0.06]} />
        <meshLambertMaterial color={colors.world.metal} />
      </mesh>
      <mesh position={[0.36, 0.97, 0]} castShadow>
        <boxGeometry args={[0.2, 0.5, 0.44]} />
        <meshLambertMaterial color={colors.world.metal} />
      </mesh>
      <Lamp colors={colors} state={state} y={1.36} />
    </group>
  );
}

const PUFFS: [number, number, number, number][] = [
  [0, 0, 0, 0.42],
  [-0.42, -0.08, 0.05, 0.3],
  [0.44, -0.06, -0.02, 0.33],
  [0.15, 0.2, -0.1, 0.32],
  [-0.2, 0.12, 0.18, 0.26],
];

/** A cloud above the meadow: the cloud seat, or a tool server somewhere on the net. It floats, held by its cable. */
export function Cloud({ colors, state, height, tint }: ModelProps & { height: number; tint: Color }) {
  const body = useRef<Group>(null);
  const still = useRef(typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useFrame(({ clock }) => {
    if (body.current && !still.current) body.current.position.y = height + Math.sin(clock.elapsedTime * 0.8 + height) * 0.08;
  });
  return (
    <group>
      <mesh position={[0, height / 2, 0]}>
        <cylinderGeometry args={[0.012, 0.012, height, 6]} />
        <meshLambertMaterial color={colors.world.ink} />
      </mesh>
      <group ref={body} position={[0, height, 0]}>
        {PUFFS.map(([x, y, z, radius]) => (
          <mesh key={`${x},${y}`} position={[x, y, z]} castShadow>
            <sphereGeometry args={[radius, 20, 14]} />
            <meshLambertMaterial color={tint} />
          </mesh>
        ))}
        <Lamp colors={colors} state={state} y={0.5} />
      </group>
    </group>
  );
}

/** A device outside that talks to the office over MCP: a mast with a dish. */
export function Antenna({ colors, state }: ModelProps) {
  return (
    <group>
      <mesh position={[0, 0.06, 0]} castShadow>
        <boxGeometry args={[0.4, 0.12, 0.4]} />
        <meshLambertMaterial color={colors.world.metal} />
      </mesh>
      <mesh position={[0, 0.9, 0]} castShadow>
        <cylinderGeometry args={[0.03, 0.045, 1.7, 8]} />
        <meshLambertMaterial color={colors.world.metal} />
      </mesh>
      <mesh position={[0, 1.25, 0.1]} rotation={[-Math.PI / 2.6, 0, 0]} castShadow>
        <sphereGeometry args={[0.3, 20, 10, 0, Math.PI * 2, 0, Math.PI / 3.2]} />
        <meshLambertMaterial color={colors.world.paper} side={DoubleSide} />
      </mesh>
      <Lamp colors={colors} state={state} y={1.8} />
    </group>
  );
}
