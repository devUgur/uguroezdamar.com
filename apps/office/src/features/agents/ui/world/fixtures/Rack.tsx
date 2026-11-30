"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, type InstancedMesh, Matrix4 } from "three";
import type { Fixture } from "../../../world/floorplan";
import { hash } from "../../../world/random";
import type { OfficeSimulation } from "../../../world/simulation";
import type { WorldColors } from "../palette";

interface RackProps {
  fixture: Fixture;
  simulation: OfficeSimulation;
  colors: WorldColors;
}

const ROWS = 11;
const COLUMNS = 7;
const COUNT = ROWS * COLUMNS;

/** Lights of a server rack: the more agents work, the busier they blink. Without work they only glow. */
export function Rack({ fixture, simulation, colors }: RackProps) {
  const mesh = useRef<InstancedMesh>(null);
  const lit = useMemo(() => [colors.world.screen, colors.rooms.server], [colors]);
  const color = useMemo(() => new Color(), []);
  const tick = useRef(-1);

  useLayoutEffect(() => {
    const matrix = new Matrix4();
    for (let index = 0; index < COUNT; index += 1) {
      const row = Math.floor(index / COLUMNS);
      matrix.setPosition(-0.22 + (index % COLUMNS) * 0.073, 0.72 - row * 0.145, 0.004);
      mesh.current?.setMatrixAt(index, matrix);
    }
    if (mesh.current) mesh.current.instanceMatrix.needsUpdate = true;
    tick.current = -1;
  }, [colors]);

  useFrame(({ clock }) => {
    const now = Math.floor(clock.elapsedTime * 7);
    if (!mesh.current || now === tick.current) return;
    tick.current = now;
    const busy = Math.min(1, simulation.load / 4);
    for (let index = 0; index < COUNT; index += 1) {
      const on = hash(`${fixture.id}:${index}:${busy ? now : 0}`) < 0.3 + busy * 0.4;
      color.copy(lit[index % 5 === 0 ? 1 : 0] ?? colors.world.screen).multiplyScalar(on ? 0.5 + busy * 0.7 : 0.08);
      mesh.current.setColorAt(index, color);
    }
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
  });

  return (
    <group position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw, 0]}>
      <instancedMesh ref={mesh} args={[undefined, undefined, COUNT]}>
        <boxGeometry args={[0.045, 0.02, 0.006]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  );
}
