"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useCursor } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { Color, type InstancedMesh, Matrix4 } from "three";
import type { OfficeLink } from "../../../links";
import type { Fixture } from "../../../world/floorplan";
import { hash } from "../../../world/random";
import type { OfficeSimulation } from "../../../world/simulation";
import type { WorldColors } from "../palette";
import type { LinkClick } from "./equipment";
import { stateColor } from "./linkColor";
import { LinkLabel } from "./LinkLabel";

interface RackProps {
  fixture: Fixture;
  simulation: OfficeSimulation;
  colors: WorldColors;
  /** The service this rack stands for; none: a free place. */
  link?: OfficeLink;
  onOpen: (click: LinkClick) => void;
  /** A click on a free rack: where services are connected. */
  onFree?: () => void;
}

const ROWS = 11;
const COLUMNS = 7;
const COUNT = ROWS * COLUMNS;

/** A device that uses the office over MCP: an antenna on its rack. */
function Antenna({ colors }: { colors: WorldColors }) {
  return (
    <group position={[0.22, 0.92, -0.3]}>
      <mesh position={[0, 0.25, 0]}>
        <cylinderGeometry args={[0.012, 0.016, 0.5, 6]} />
        <meshLambertMaterial color={colors.world.metal} />
      </mesh>
      <mesh position={[0, 0.52, 0]}>
        <sphereGeometry args={[0.035, 10, 8]} />
        <meshBasicMaterial color={colors.rooms.server} />
      </mesh>
    </group>
  );
}

/**
 * A rack of the server room. With a service it carries its name and blinks in the state's color as the agents work;
 * a free rack only glows faintly. A click opens the service, or on a free rack the place to connect one.
 */
export function Rack({ fixture, simulation, colors, link, onOpen, onFree }: RackProps) {
  const mesh = useRef<InstancedMesh>(null);
  const lit = useMemo(() => [link ? stateColor(colors, link.state) : colors.world.screen, colors.rooms.server], [colors, link]);
  const color = useMemo(() => new Color(), []);
  const tick = useRef(-1);
  const [hovered, setHovered] = useState(false);
  const clickable = Boolean(link || onFree);
  useCursor(hovered && clickable);

  useLayoutEffect(() => {
    const matrix = new Matrix4();
    for (let index = 0; index < COUNT; index += 1) {
      const row = Math.floor(index / COLUMNS);
      matrix.setPosition(-0.22 + (index % COLUMNS) * 0.073, 0.62 - row * 0.125, 0.004);
      mesh.current?.setMatrixAt(index, matrix);
    }
    if (mesh.current) mesh.current.instanceMatrix.needsUpdate = true;
    tick.current = -1;
  }, [colors, link]);

  useFrame(({ clock }) => {
    const now = Math.floor(clock.elapsedTime * 7);
    if (!mesh.current || now === tick.current) return;
    tick.current = now;
    const running = link && link.state !== "offline";
    const busy = running ? Math.min(1, simulation.load / 4 + (link.state === "working" ? 0.5 : 0)) : 0;
    for (let index = 0; index < COUNT; index += 1) {
      const on = running && hash(`${fixture.id}:${index}:${busy ? now : 0}`) < 0.3 + busy * 0.4;
      color.copy(lit[index % 5 === 0 ? 1 : 0] ?? colors.world.screen).multiplyScalar(on ? 0.5 + busy * 0.7 : link ? 0.12 : 0.05);
      mesh.current.setColorAt(index, color);
    }
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
  });

  return (
    <group position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw, 0]}>
      {/* The front as one target: the lights themselves are too small to hit. */}
      <mesh
        visible={false}
        onClick={(event) => {
          if (event.delta >= 6) return;
          event.stopPropagation();
          if (link) onOpen({ id: link.id, x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
          else onFree?.();
        }}
        onPointerOver={() => setHovered(true)}
        onPointerOut={() => setHovered(false)}
      >
        <planeGeometry args={[0.66, 1.6]} />
      </mesh>
      <instancedMesh ref={mesh} args={[undefined, undefined, COUNT]}>
        <boxGeometry args={[0.045, 0.02, 0.006]} />
        <meshBasicMaterial />
      </instancedMesh>
      {link?.kind === "device" ? <Antenna colors={colors} /> : null}
      {link ? <LinkLabel link={link} colors={colors} y={1.28} hovered={hovered} scale={0.5} /> : null}
    </group>
  );
}
