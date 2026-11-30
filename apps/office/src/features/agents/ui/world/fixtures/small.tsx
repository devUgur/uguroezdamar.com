"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group, Mesh, MeshBasicMaterial } from "three";
import type { Fixture } from "../../../world/floorplan";
import { box, cylinder, sphere } from "../../../world/parts";
import type { OfficeSimulation } from "../../../world/simulation";
import { Baked } from "../Baked";
import { slotColor, type WorldColors } from "../palette";

interface FixtureProps {
  fixture: Fixture;
  simulation: OfficeSimulation;
  colors: WorldColors;
}

const LAMP_FOOT = [cylinder("dark", 0.07, 0.02, [0, 0.01, 0]), box("dark", [0.015, 0.34, 0.015], [0, 0.18, 0], { turn: [0.12, 0, 0] }), box("dark", [0.015, 0.2, 0.015], [0.0, 0.38, 0.09], { turn: [1.15, 0, 0] })];
const LAMP_HEAD = [cylinder("accent", 0.08, 0.06, [0, 0.4, 0.17], 0.035)];

/** Lit while the owner of the desk is there. */
export function Lamp({ fixture, simulation, colors }: FixtureProps) {
  const bulb = useRef<MeshBasicMaterial>(null);
  const items = useMemo(() => [{ parts: [...LAMP_FOOT, ...LAMP_HEAD], color: (slot: Parameters<typeof slotColor>[1]) => slotColor(colors, slot, "forum") }], [colors]);
  useFrame(() => {
    if (bulb.current) bulb.current.color.copy(colors.world.attention).multiplyScalar(fixture.ownerId && simulation.isAtDesk(fixture.ownerId) ? 1.5 : 0.25);
  });
  return (
    <group position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw + 0.6, 0]}>
      <Baked items={items} />
      <mesh position={[0, 0.372, 0.17]} rotation={[Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.068, 20]} />
        <meshBasicMaterial ref={bulb} toneMapped={false} />
      </mesh>
    </group>
  );
}

const MACHINE = [
  box("dark", [0.44, 0.42, 0.4], [0, 0.21, -0.04], { bevel: 0.04 }),
  box("metal", [0.38, 0.05, 0.22], [0, 0.03, 0.16], { bevel: 0.015 }),
  box("metal", [0.46, 0.05, 0.42], [0, 0.43, -0.04], { bevel: 0.02 }),
  box("metal", [0.16, 0.05, 0.12], [0, 0.3, 0.2], { bevel: 0.015 }),
  ...[-0.12, 0, 0.12].map((x) => sphere("accent", [0.018, 0.018, 0.012], [x, 0.38, 0.162])),
  cylinder("paper", 0.04, 0.085, [0, 0.1, 0.18], 0.05),
];
const PUFFS = [0, 1, 2, 3];

/** The coffee machine; it steams while somebody waits for a coffee. */
export function CoffeeMachine({ fixture, simulation, colors }: FixtureProps) {
  const steam = useRef<Group>(null);
  const items = useMemo(() => [{ parts: MACHINE, color: (slot: Parameters<typeof slotColor>[1]) => slotColor(colors, slot, "lounge") }], [colors]);
  useFrame(({ clock }) => {
    if (!steam.current) return;
    steam.current.visible = simulation.brewing;
    steam.current.children.forEach((child, index) => {
      const life = (clock.elapsedTime * 0.45 + index / PUFFS.length) % 1;
      child.position.set(Math.sin(life * 5 + index) * 0.03, life * 0.45, 0);
      child.scale.setScalar(0.4 + life);
      ((child as Mesh).material as MeshBasicMaterial).opacity = Math.sin(life * Math.PI) * 0.3;
    });
  });
  return (
    <group position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw, 0]}>
      <Baked items={items} />
      <group ref={steam} position={[0, 0.2, 0.2]}>
        {PUFFS.map((puff) => (
          <mesh key={puff}>
            <sphereGeometry args={[0.04, 10, 8]} />
            <meshBasicMaterial color={colors.world.paper} transparent depthWrite={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Over the forum table: faint while nobody is there, bright while two agents hand work over. */
export function Hologram({ fixture, simulation, colors }: FixtureProps) {
  const group = useRef<Group>(null);
  const material = useRef<MeshBasicMaterial>(null);
  useFrame(({ clock }, delta) => {
    if (!group.current || !material.current) return;
    const active = simulation.handingOver;
    group.current.rotation.y = clock.elapsedTime * (active ? 0.9 : 0.25);
    group.current.position.y = fixture.y + 0.42 + Math.sin(clock.elapsedTime * 1.2) * 0.02;
    material.current.opacity += ((active ? 0.95 : 0.3) - material.current.opacity) * (1 - Math.exp(-4 * Math.min(delta, 0.1)));
  });
  return (
    <group ref={group} position={[fixture.x, fixture.y, fixture.z]}>
      <mesh>
        <icosahedronGeometry args={[0.24, 0]} />
        <meshBasicMaterial ref={material} color={colors.world.screen} wireframe transparent opacity={0.3} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}
