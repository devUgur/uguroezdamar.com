"use client";

import { useEffect, useMemo, useState } from "react";
import { useCursor } from "@react-three/drei";
import { CanvasTexture, SRGBColorSpace } from "three";
import type { Fixture } from "../../../world/floorplan";
import type { DeskSign } from "../../office/seats";
import type { WorldColors } from "../palette";

/** The signs on the desks by the one who sits there, and what a click on one does. */
export interface OfficeSigns {
  byOwner: Readonly<Record<string, DeskSign>>;
  onOpen: (seatId: string) => void;
}

interface SignProps {
  fixture: Fixture;
  sign: DeskSign;
  colors: WorldColors;
  onOpen: (seatId: string) => void;
}

const WIDTH = 0.98;
const HEIGHT = 0.3;
const PX = 480;

function fitted(context: CanvasRenderingContext2D, text: string, width: number): string {
  let shown = text;
  while (shown.length > 1 && context.measureText(shown).width > width) shown = `${shown.slice(0, -2).trimEnd()}…`;
  return shown;
}

function drawSign({ title, text, online, working }: DeskSign, { app, rooms }: WorldColors): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * PX;
  canvas.height = HEIGHT * PX;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = app.background.getStyle();
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.beginPath();
    context.arc(50, 50, 15, 0, Math.PI * 2);
    context.fillStyle = (working ? rooms.dev : online ? rooms.qa : app["muted-foreground"]).getStyle();
    context.fill();
    context.fillStyle = app.foreground.getStyle();
    context.font = `600 48px Inter, sans-serif`;
    context.fillText(fitted(context, title, canvas.width - 110), 82, 67);
    context.fillStyle = app["muted-foreground"].getStyle();
    context.font = `38px Inter, sans-serif`;
    context.fillText(fitted(context, text, canvas.width - 70), 36, 120);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Whose workplace a desk is: the machine's name and what runs there. A click opens the machine in the inspector. */
export function Sign({ fixture, sign, colors, onOpen }: SignProps) {
  const texture = useMemo(() => drawSign(sign, colors), [sign, colors]);
  useEffect(() => () => texture.dispose(), [texture]);
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);
  return (
    <group
      position={[fixture.x, fixture.y, fixture.z]}
      rotation={[0, fixture.yaw, 0]}
      onClick={(event) => {
        event.stopPropagation();
        if (event.delta < 6) onOpen(sign.seatId);
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      <mesh castShadow>
        <boxGeometry args={[WIDTH + 0.05, HEIGHT + 0.05, 0.03]} />
        <meshLambertMaterial color={hovered ? colors.rooms.dev : colors.world["wood-dark"]} />
      </mesh>
      <mesh position={[0, 0, 0.0165]}>
        <planeGeometry args={[WIDTH, HEIGHT]} />
        <meshBasicMaterial map={texture} />
      </mesh>
    </group>
  );
}
