"use client";

import { useEffect, useMemo, useState } from "react";
import { useCursor } from "@react-three/drei";
import { CanvasTexture, SRGBColorSpace } from "three";
import type { OfficeLink } from "../../../links";
import type { Fixture } from "../../../world/floorplan";
import type { WorldColors } from "../palette";
import type { LinkClick } from "./equipment";
import { stateColor } from "./linkColor";
import { LinkLabel } from "./LinkLabel";

const SIZE = { width: 0.15, height: 0.42, depth: 0.3 };
const PX = 600;

/** The spine: the name from bottom to top, as on a binder in a shelf, under a ring in the state's color. */
function drawSpine(link: OfficeLink, colors: WorldColors): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE.width * PX;
  canvas.height = SIZE.height * PX;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = colors.world.paper.getStyle();
    context.fillRect(10, 10, canvas.width - 20, canvas.height - 20);
    context.beginPath();
    context.arc(canvas.width / 2, canvas.height - 40, 16, 0, Math.PI * 2);
    context.fillStyle = stateColor(colors, link.state).getStyle();
    context.fill();
    context.save();
    context.translate(canvas.width / 2 + 13, canvas.height - 72);
    context.rotate(-Math.PI / 2);
    context.fillStyle = colors.world.ink.getStyle();
    context.font = `600 38px Inter, sans-serif`;
    let shown = link.name;
    while (shown.length > 1 && context.measureText(shown).width > canvas.height - 100) shown = `${shown.slice(0, -2).trimEnd()}…`;
    context.fillText(shown, 0, 0);
    context.restore();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

interface BinderProps {
  fixture: Fixture;
  link: OfficeLink;
  colors: WorldColors;
  onOpen: (click: LinkClick) => void;
}

/** A repository in the archive: a binder in the project's color. It leans out under the pointer and opens on a click. */
export function Binder({ fixture, link, colors, onOpen }: BinderProps) {
  const spine = useMemo(() => drawSpine(link, colors), [link, colors]);
  useEffect(() => () => spine.dispose(), [spine]);
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);
  return (
    <group
      position={[fixture.x, fixture.y, fixture.z]}
      rotation={[0, fixture.yaw, 0]}
      onClick={(event) => {
        event.stopPropagation();
        if (event.delta < 6) onOpen({ id: link.id, x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      <group position={[0, 0, hovered ? 0.08 : 0]}>
        <mesh position={[0, SIZE.height / 2, 0]} castShadow>
          <boxGeometry args={[SIZE.width, SIZE.height, SIZE.depth]} />
          <meshLambertMaterial color={link.tone ? colors.projects[link.tone] : colors.world.wood} />
        </mesh>
        <mesh position={[0, SIZE.height / 2, SIZE.depth / 2 + 0.001]}>
          <planeGeometry args={[SIZE.width * 0.82, SIZE.height * 0.9]} />
          <meshLambertMaterial map={spine} />
        </mesh>
      </group>
      {hovered ? <LinkLabel link={link} colors={colors} y={SIZE.height + 0.35} hovered scale={0.6} /> : null}
    </group>
  );
}
