"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group, Mesh, MeshBasicMaterial } from "three";
import type { Fixture } from "../../../world/floorplan";
import { box, cylinder, sphere, type MaterialSlot } from "../../../world/parts";
import type { RoomKind } from "../../../world/rooms";
import type { OfficeSimulation } from "../../../world/simulation";
import { Baked } from "../Baked";
import { slotColor, type WorldColors } from "../palette";

interface FixtureProps {
  fixture: Fixture;
  simulation: OfficeSimulation;
  colors: WorldColors;
}

function useItems(parts: Parameters<typeof Baked>[0]["items"][number]["parts"], colors: WorldColors, room: RoomKind) {
  return useMemo(() => [{ parts, color: (slot: MaterialSlot) => slotColor(colors, slot, room) }], [parts, colors, room]);
}

const MACHINE = [
  box("accent", [0.42, 0.4, 0.38], [0, 0.2, -0.04], { bevel: 0.07 }),
  box("metal", [0.36, 0.04, 0.2], [0, 0.03, 0.15], { bevel: 0.015 }),
  box("woodLight", [0.44, 0.05, 0.4], [0, 0.41, -0.04], { bevel: 0.02 }),
  box("metal", [0.15, 0.05, 0.12], [0, 0.28, 0.18], { bevel: 0.015 }),
  ...[-0.11, 0, 0.11].map((x) => sphere("brass", [0.018, 0.018, 0.012], [x, 0.36, 0.152])),
  cylinder("paper", 0.034, 0.075, [0, 0.09, 0.17], 0.044),
  ...[-0.12, 0.1].map((x) => cylinder("paper", 0.036, 0.07, [x, 0.47, -0.04], 0.044)),
];
const PUFFS = [0, 1, 2, 3];

/** The coffee machine; it steams while somebody waits for a coffee. */
export function CoffeeSteam({ fixture, simulation, colors }: FixtureProps) {
  const steam = useRef<Group>(null);
  const items = useItems(MACHINE, colors, "lounge");
  const warmUp = useRef(4);
  useFrame(({ clock }) => {
    if (!steam.current) return;
    if (warmUp.current > 0) warmUp.current -= 1;
    steam.current.visible = simulation.brewing || warmUp.current > 0;
    if (!steam.current.visible) return;
    steam.current.children.forEach((child, index) => {
      const life = (clock.elapsedTime * 0.45 + index / PUFFS.length) % 1;
      child.position.set(Math.sin(life * 5 + index) * 0.03, life * 0.45, 0);
      child.scale.setScalar(0.4 + life);
      ((child as Mesh).material as MeshBasicMaterial).opacity = Math.sin(life * Math.PI) * 0.35;
    });
  });
  return (
    <group position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw, 0]}>
      <Baked items={items} />
      <group ref={steam} position={[0, 0.16, 0.18]}>
        {PUFFS.map((puff) => (
          <mesh key={puff}>
            <sphereGeometry args={[0.04, 8, 6]} />
            <meshBasicMaterial color={colors.world.paper} transparent depthWrite={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Curled up in its basket. */
const CAT = [
  sphere("fur", [0.19, 0.1, 0.16], [0, 0.07, 0]),
  sphere("fur", [0.085, 0.075, 0.08], [0.13, 0.1, 0.07]),
  ...[-1, 1].map((side) => cylinder("fur", 0.028, 0.06, [0.15 + side * 0.035, 0.175, 0.06 - side * 0.03], 0.004)),
  sphere("paper", [0.04, 0.03, 0.035], [0.19, 0.085, 0.11]),
  sphere("dark", [0.012, 0.009, 0.009], [0.222, 0.095, 0.13]),
  ...[0, 1, 2, 3, 4].map((step) => sphere("fur", [0.04, 0.035, 0.04], [0.16 - step * 0.075, 0.05, 0.15 - Math.abs(step - 2) * 0.012])),
  ...[-0.06, 0, 0.06].map((x) => sphere("woodDark", [0.02, 0.012, 0.1], [x, 0.163 - Math.abs(x) * 0.2, 0])),
];

/** The office cat: asleep, breathing, with an ear for whoever makes coffee. */
export function Cat({ fixture, simulation, colors }: FixtureProps) {
  const body = useRef<Group>(null);
  const items = useItems(CAT, colors, "lounge");
  useFrame(({ clock }) => {
    if (!body.current) return;
    body.current.scale.set(1, 1 + Math.sin(clock.elapsedTime * 1.3) * 0.045, 1);
    body.current.rotation.z = simulation.brewing ? Math.sin(clock.elapsedTime * 9) * 0.012 : 0;
  });
  return (
    <group position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw, 0]}>
      <group ref={body}>
        <Baked items={items} />
      </group>
    </group>
  );
}

const FLAMES = [
  { x: -0.1, height: 0.3, slot: "ember" },
  { x: 0.08, height: 0.36, slot: "ember" },
  { x: 0, height: 0.22, slot: "warm" },
] as const;

/** Flames in the fireplace. */
export function Fire({ fixture, colors }: FixtureProps) {
  const flames = useRef<Group>(null);
  useFrame(({ clock }) => {
    flames.current?.children.forEach((flame, index) => {
      const time = clock.elapsedTime * (7 + index * 1.7) + index * 2;
      flame.scale.set(1 + Math.sin(time * 1.3) * 0.12, 1 + Math.sin(time) * 0.18 + Math.sin(time * 2.3) * 0.08, 1);
      flame.rotation.z = Math.sin(time * 0.7) * 0.08;
    });
  });
  return (
    <group ref={flames} position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw, 0]}>
      {FLAMES.map(({ x, height, slot }, index) => (
        <mesh key={x} position={[x, height / 2, index === 2 ? 0.06 : 0]}>
          <coneGeometry args={[0.1, height, 8]} />
          <meshBasicMaterial color={colors.world[slot]} transparent opacity={0.88} />
        </mesh>
      ))}
    </group>
  );
}
