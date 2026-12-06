"use client";

import { useEffect, useMemo, useState } from "react";
import { useCursor } from "@react-three/drei";
import { CanvasTexture, SRGBColorSpace } from "three";
import type { Fixture } from "../../../world/floorplan";
import type { DeskSign } from "../../office/seats";
import type { WorldColors } from "../palette";
import type { LinkClick } from "./equipment";

/** The signs on the desks by the one who sits there, and what a click on one does without a workplace card. */
export interface OfficeSigns {
  byOwner: Readonly<Record<string, DeskSign>>;
  onOpen: (seatId: string) => void;
}

interface SignProps {
  fixture: Fixture;
  sign: DeskSign;
  colors: WorldColors;
  /** `id` is the seat. */
  onOpen: (click: LinkClick) => void;
}

const WIDTH = 0.34;
const HEIGHT = 0.11;
const PX = 1200;
/** How far the two faces of the plate lean back. */
const LEAN = 0.32;

function fitted(context: CanvasRenderingContext2D, text: string, width: number): string {
  let shown = text;
  while (shown.length > 1 && context.measureText(shown).width > width) shown = `${shown.slice(0, -2).trimEnd()}…`;
  return shown;
}

function drawPlate({ title, text, online, working }: DeskSign, { app, rooms, world }: WorldColors): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * PX;
  canvas.height = HEIGHT * PX;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = world.paper.getStyle();
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = (working ? rooms.dev : online ? rooms.qa : app["muted-foreground"]).getStyle();
    context.fillRect(0, canvas.height - 14, canvas.width, 14);
    context.beginPath();
    context.arc(34, 46, 12, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = world.ink.getStyle();
    context.font = `600 42px Inter, sans-serif`;
    context.fillText(fitted(context, title, canvas.width - 70), 56, 60);
    context.fillStyle = app["muted-foreground"].getStyle();
    context.font = `30px Inter, sans-serif`;
    context.fillText(fitted(context, text, canvas.width - 40), 22, 104);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * The nameplate at the front of a desk: the machine's name, what runs there, and a stripe in the state's color. Small
 * like a real one; a click opens the workplace.
 */
export function Sign({ fixture, sign, colors, onOpen }: SignProps) {
  const texture = useMemo(() => drawPlate(sign, colors), [sign, colors]);
  useEffect(() => () => texture.dispose(), [texture]);
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);
  const depth = Math.sin(LEAN) * HEIGHT;
  const rise = Math.cos(LEAN) * HEIGHT;
  return (
    <group
      position={[fixture.x, fixture.y, fixture.z]}
      rotation={[0, fixture.yaw, 0]}
      scale={hovered ? 1.15 : 1}
      onClick={(event) => {
        event.stopPropagation();
        if (event.delta < 6) onOpen({ id: sign.seatId, x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      {/* A folded plate: the front with the name, the back plain. */}
      <mesh position={[0, rise / 2, depth / 2]} rotation={[-LEAN, 0, 0]} castShadow>
        <boxGeometry args={[WIDTH + 0.012, HEIGHT, 0.006]} />
        <meshLambertMaterial color={hovered ? colors.rooms.dev : colors.world["wood-dark"]} />
      </mesh>
      <mesh position={[0, rise / 2, depth / 2 + 0.0035]} rotation={[-LEAN, 0, 0]}>
        <planeGeometry args={[WIDTH, HEIGHT - 0.006]} />
        <meshBasicMaterial map={texture} />
      </mesh>
      <mesh position={[0, rise / 2, -depth / 2]} rotation={[LEAN, 0, 0]}>
        <boxGeometry args={[WIDTH + 0.012, HEIGHT, 0.006]} />
        <meshLambertMaterial color={colors.world["wood-dark"]} />
      </mesh>
    </group>
  );
}
