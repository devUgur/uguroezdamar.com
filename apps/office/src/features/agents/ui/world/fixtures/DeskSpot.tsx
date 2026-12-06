"use client";

import { useState, type ReactNode } from "react";
import { useCursor } from "@react-three/drei";
import type { OfficeLink } from "../../../links";
import type { Fixture } from "../../../world/floorplan";
import type { WorldColors } from "../palette";
import type { LinkClick } from "./equipment";
import { LinkLabel } from "./LinkLabel";

interface DeskSpotProps {
  fixture: Fixture;
  colors: WorldColors;
  /** The workplace behind the desk; none: a desk without a machine, nothing to open. */
  link?: OfficeLink;
  onOpen: (click: LinkClick) => void;
  children: ReactNode;
}

/** The computer on a desk as something to click: under the pointer it names the workplace, a click opens its card. */
export function DeskSpot({ fixture, colors, link, onOpen, children }: DeskSpotProps) {
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);
  if (!link) return children;
  return (
    <group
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
      {children}
      {hovered ? (
        <group position={[fixture.x, fixture.y, fixture.z]}>
          <LinkLabel link={link} colors={colors} y={0.85} hovered scale={0.5} />
        </group>
      ) : null}
    </group>
  );
}
