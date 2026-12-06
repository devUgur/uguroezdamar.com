"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group, MeshBasicMaterial } from "three";
import type { Fixture } from "../../../world/floorplan";
import type { OfficeSimulation } from "../../../world/simulation";
import type { DeskDeviceKind } from "../../office/seats";
import type { WorldColors } from "../palette";
import { Laptop, useDeskScreen } from "./Laptop";

interface DeskDeviceProps {
  fixture: Fixture;
  simulation: OfficeSimulation;
  colors: WorldColors;
  device: DeskDeviceKind;
}

/** A computer with a screen on a stand: the screen shows what its owner does. */
function Monitor({ fixture, simulation, colors }: Omit<DeskDeviceProps, "device">) {
  const { screen, idle } = useDeskScreen(fixture.ownerId, simulation, colors);
  return (
    <group position={[0, 0, -0.16]}>
      <mesh position={[0, 0.012, 0]}>
        <boxGeometry args={[0.2, 0.024, 0.14]} />
        <meshLambertMaterial color={colors.world.metal} />
      </mesh>
      <mesh position={[0, 0.12, -0.02]}>
        <boxGeometry args={[0.04, 0.2, 0.03]} />
        <meshLambertMaterial color={colors.world.metal} />
      </mesh>
      <mesh position={[0, 0.3, 0]} castShadow>
        <boxGeometry args={[0.56, 0.34, 0.03]} />
        <meshLambertMaterial color={colors.world.dark} />
      </mesh>
      <mesh ref={screen as never} position={[0, 0.3, 0.0155]} material={idle}>
        <planeGeometry args={[0.52, 0.3]} />
      </mesh>
    </group>
  );
}

const LIGHTS = [0.08, 0.14, 0.2, 0.26];

/** A server without a screen, a VPS for example: a small tower whose lights run while its owner works. */
function Tower({ fixture, simulation, colors }: Omit<DeskDeviceProps, "device">) {
  const lights = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (!lights.current || !fixture.ownerId) return;
    const busy = simulation.activityOf(fixture.ownerId) === "working";
    const tick = Math.floor(clock.elapsedTime * 6);
    lights.current.children.forEach((child, index) => {
      const material = (child as unknown as { material: MeshBasicMaterial }).material;
      material.opacity = busy ? ((tick + index * 3) % 4 < 2 ? 1 : 0.2) : 0.7;
    });
  });
  return (
    <group position={[0.42, 0, -0.12]}>
      <mesh position={[0, 0.2, 0]} castShadow>
        <boxGeometry args={[0.22, 0.4, 0.36]} />
        <meshLambertMaterial color={colors.world.dark} />
      </mesh>
      <group ref={lights}>
        {LIGHTS.map((y) => (
          <mesh key={y} position={[-0.05, y + 0.06, 0.181]}>
            <planeGeometry args={[0.08, 0.018]} />
            <meshBasicMaterial color={colors.rooms.qa} transparent />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** A little cloud over the desk: this workplace runs in the cloud. */
function CloudMark({ colors }: { colors: WorldColors }) {
  const cloud = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (cloud.current) cloud.current.position.y = 0.62 + Math.sin(clock.elapsedTime * 0.9) * 0.025;
  });
  return (
    <group ref={cloud} position={[0.45, 0.62, -0.2]}>
      {[
        [0, 0, 0.11],
        [-0.1, -0.02, 0.08],
        [0.1, -0.02, 0.085],
        [0.03, 0.06, 0.08],
      ].map(([x = 0, y = 0, radius = 0.1]) => (
        <mesh key={`${x},${y}`} position={[x, y, 0]}>
          <sphereGeometry args={[radius, 16, 12]} />
          <meshLambertMaterial color={colors.world.paper} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * What stands on a desk follows from the machine behind its seat: a Mac as a laptop, a Windows computer with a screen,
 * a Linux machine (a VPS, say) as a server, the cloud seat as a laptop under a cloud. A desk without a seat keeps the laptop.
 */
export function DeskDevice({ fixture, simulation, colors, device }: DeskDeviceProps) {
  if (device === "laptop") return <Laptop fixture={fixture} simulation={simulation} colors={colors} />;
  return (
    <group position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw, 0]}>
      {device === "desktop" || device === "server" ? <Monitor fixture={fixture} simulation={simulation} colors={colors} /> : null}
      {device === "server" ? <Tower fixture={fixture} simulation={simulation} colors={colors} /> : null}
      {device === "cloud" ? (
        <>
          <Laptop fixture={{ ...fixture, x: 0, y: 0, z: 0, yaw: 0 }} simulation={simulation} colors={colors} />
          <CloudMark colors={colors} />
        </>
      ) : null}
    </group>
  );
}
