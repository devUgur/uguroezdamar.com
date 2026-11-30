"use client";

import { memo, useEffect, useMemo } from "react";
import { bake, FINISHES, type BakeItem, type Finish } from "./bake";

interface BakedProps {
  items: readonly BakeItem[];
  /** Throws and takes the one shadow that is drawn at the start. */
  shadow?: boolean;
}

function FinishMaterial({ finish }: { finish: Finish }) {
  switch (finish) {
    case "metal":
      return <meshPhongMaterial vertexColors shininess={60} specular="#8a8a8a" />;
    case "glow":
      return <meshBasicMaterial vertexColors />;
    case "glass":
      return <meshBasicMaterial vertexColors transparent opacity={0.13} depthWrite={false} />;
    default:
      return <meshLambertMaterial vertexColors />;
  }
}

/** Furniture and walls as one mesh per finish. Items must keep their identity between renders. */
export const Baked = memo(function Baked({ items, shadow = false }: BakedProps) {
  const geometries = useMemo(() => bake(items), [items]);
  useEffect(() => () => Object.values(geometries).forEach((geometry) => geometry.dispose()), [geometries]);
  return FINISHES.map((finish) => {
    const geometry = geometries[finish];
    if (!geometry) return null;
    const solid = shadow && (finish === "matte" || finish === "metal");
    return (
      <mesh key={finish} geometry={geometry} castShadow={solid} receiveShadow={solid} matrixAutoUpdate={false}>
        <FinishMaterial finish={finish} />
      </mesh>
    );
  });
});
