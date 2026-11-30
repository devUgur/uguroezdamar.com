"use client";

import { useEffect, useMemo } from "react";
import { bake, FINISHES, type BakeItem, type Finish } from "./bake";

interface BakedProps {
  items: readonly BakeItem[];
  castShadow?: boolean;
}

function FinishMaterial({ finish }: { finish: Finish }) {
  switch (finish) {
    case "metal":
      return <meshStandardMaterial vertexColors roughness={0.34} metalness={0.75} />;
    case "glow":
      return <meshBasicMaterial vertexColors toneMapped={false} />;
    case "glass":
      return <meshStandardMaterial vertexColors transparent opacity={0.16} roughness={0.08} depthWrite={false} />;
    default:
      return <meshStandardMaterial vertexColors roughness={0.72} />;
  }
}

/** Furniture and walls as one mesh per finish. Items must keep their identity between renders. */
export function Baked({ items, castShadow = true }: BakedProps) {
  const geometries = useMemo(() => bake(items), [items]);
  useEffect(() => () => Object.values(geometries).forEach((geometry) => geometry.dispose()), [geometries]);
  return FINISHES.map((finish) => {
    const geometry = geometries[finish];
    if (!geometry) return null;
    const solid = finish === "matte" || finish === "metal";
    return (
      <mesh key={finish} geometry={geometry} castShadow={castShadow && solid} receiveShadow={solid}>
        <FinishMaterial finish={finish} />
      </mesh>
    );
  });
}
