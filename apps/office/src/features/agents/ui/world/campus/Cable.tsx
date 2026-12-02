"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { CatmullRomCurve3, type Color, type Mesh, TubeGeometry, Vector3 } from "three";
import type { Vec2 } from "../../../world/geometry";

interface CableProps {
  from: Vec2;
  to: Vec2;
  color: Color;
  /** A light that runs along it into the building while data flows. */
  pulse: Color | null;
}

/** A cable over the meadow from a connection to the wall of its room, with a little slack. */
export function Cable({ from, to, color, pulse }: CableProps) {
  const curve = useMemo(() => {
    const middle = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
    const length = Math.hypot(to.x - from.x, to.z - from.z) || 1;
    const sag = Math.min(0.5, length * 0.12);
    // Sideways, so it lies in a gentle bow.
    const side = { x: -(to.z - from.z) / length, z: (to.x - from.x) / length };
    return new CatmullRomCurve3([new Vector3(from.x, 0.03, from.z), new Vector3(middle.x + side.x * sag, 0.03, middle.z + side.z * sag), new Vector3(to.x, 0.03, to.z)]);
  }, [from, to]);
  const geometry = useMemo(() => new TubeGeometry(curve, 24, 0.022, 5, false), [curve]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const light = useRef<Mesh>(null);
  const offset = useMemo(() => Math.random(), []);
  const point = useMemo(() => new Vector3(), []);
  useFrame(({ clock }) => {
    if (!light.current) return;
    curve.getPointAt((clock.elapsedTime * 0.35 + offset) % 1, point);
    light.current.position.copy(point);
  });
  return (
    <>
      <mesh geometry={geometry} receiveShadow>
        <meshLambertMaterial color={color} />
      </mesh>
      {pulse ? (
        <mesh ref={light}>
          <sphereGeometry args={[0.06, 10, 8]} />
          <meshBasicMaterial color={pulse} />
        </mesh>
      ) : null}
    </>
  );
}
