"use client";

import { useMemo, useRef, useState } from "react";
import { useCursor } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import type { Group, Mesh } from "three";
import type { OfficeLink } from "../../../links";
import type { Fixture } from "../../../world/floorplan";
import type { OfficeSimulation } from "../../../world/simulation";
import type { WorldColors } from "../palette";
import type { LinkClick } from "./equipment";
import { stateColor } from "./linkColor";
import { LinkLabel } from "./LinkLabel";

interface CoreProps {
  fixture: Fixture;
  simulation: OfficeSimulation;
  colors: WorldColors;
  /** The provider this case holds; none: an empty case. */
  link?: OfficeLink;
  onOpen: (click: LinkClick) => void;
}

/** Height of the core above the plinth, inside the glass. */
const FLOAT = 0.31;
const SPARKS = 3;

/**
 * A model provider: a core in its color that floats in the glass case and breathes. The more the agents work, the
 * faster it pulses and the faster its sparks circle; the ring shows the state, a provider that needs the owner in red.
 */
export function Core({ fixture, simulation, colors, link, onOpen }: CoreProps) {
  const core = useRef<Mesh>(null);
  const sparks = useRef<Group>(null);
  const [hovered, setHovered] = useState(false);
  useCursor(hovered && Boolean(link));
  const color = useMemo(() => (link?.tone ? colors.projects[link.tone] : colors.world.screen), [colors, link]);
  const halo = useMemo(() => (link ? stateColor(colors, link.state) : colors.world.screen), [colors, link]);
  const phase = useMemo(() => fixture.x * 1.7 + fixture.z, [fixture]);

  useFrame(({ clock }, delta) => {
    if (!link || !core.current || !sparks.current) return;
    const busy = link.state === "ready" || link.state === "working" ? Math.min(1, 0.15 + simulation.load / 4) : 0;
    const time = clock.elapsedTime;
    const breath = 1 + Math.sin(time * (1.2 + busy * 3) + phase) * (0.05 + busy * 0.07);
    core.current.scale.setScalar(breath * (hovered ? 1.12 : 1));
    core.current.position.y = FLOAT + Math.sin(time * 0.8 + phase) * 0.025;
    sparks.current.rotation.y += delta * (0.4 + busy * 2.6);
  });

  return (
    <group position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw, 0]}>
      {link ? (
        <>
          <mesh
            ref={core}
            position={[0, FLOAT, 0]}
            onClick={(event) => {
              if (event.delta >= 6) return;
              event.stopPropagation();
              onOpen({ id: link.id, x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
            }}
            onPointerOver={(event) => {
              event.stopPropagation();
              setHovered(true);
            }}
            onPointerOut={() => setHovered(false)}
          >
            <icosahedronGeometry args={[0.13, 2]} />
            <meshBasicMaterial color={color} />
          </mesh>
          <mesh position={[0, FLOAT, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.16, 0.006, 6, 40]} />
            <meshBasicMaterial color={halo} />
          </mesh>
          <group ref={sparks} position={[0, FLOAT, 0]}>
            {Array.from({ length: SPARKS }, (_, index) => {
              const angle = (index / SPARKS) * Math.PI * 2;
              return (
                <mesh key={index} position={[Math.cos(angle) * 0.16, Math.sin(angle * 2) * 0.05, Math.sin(angle) * 0.16]}>
                  <sphereGeometry args={[0.016, 8, 6]} />
                  <meshBasicMaterial color={halo} />
                </mesh>
              );
            })}
          </group>
          <LinkLabel link={link} colors={colors} y={0.95} hovered={hovered} scale={0.5} />
        </>
      ) : (
        <mesh position={[0, FLOAT, 0]}>
          <icosahedronGeometry args={[0.07, 1]} />
          <meshLambertMaterial color={colors.world.metal} />
        </mesh>
      )}
    </group>
  );
}
