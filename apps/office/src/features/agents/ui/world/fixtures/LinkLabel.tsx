"use client";

import { useEffect, useMemo } from "react";
import { Billboard } from "@react-three/drei";
import { CanvasTexture, SRGBColorSpace } from "three";
import { LINK_KIND_LABEL, type OfficeLink } from "../../../links";
import type { WorldColors } from "../palette";
import { stateColor } from "./linkColor";

const WIDTH = 1.5;
const HEIGHT = 0.42;
const PX = 400;

function fitted(context: CanvasRenderingContext2D, text: string, width: number): string {
  let shown = text;
  while (shown.length > 1 && context.measureText(shown).width > width) shown = `${shown.slice(0, -2).trimEnd()}…`;
  return shown;
}

function drawLabel(link: OfficeLink, colors: WorldColors): CanvasTexture {
  const { app } = colors;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * PX;
  canvas.height = HEIGHT * PX;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = app.background.getStyle();
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.beginPath();
    context.arc(44, 52, 15, 0, Math.PI * 2);
    context.fillStyle = stateColor(colors, link.state).getStyle();
    context.fill();
    context.fillStyle = app["muted-foreground"].getStyle();
    context.font = `26px "JetBrains Mono", monospace`;
    context.fillText(fitted(context, LINK_KIND_LABEL[link.kind].toUpperCase(), canvas.width - 100), 74, 62);
    context.fillStyle = app.foreground.getStyle();
    context.font = `600 46px Inter, sans-serif`;
    context.fillText(fitted(context, link.name, canvas.width - 56), 28, 116);
    context.fillStyle = app["muted-foreground"].getStyle();
    context.font = `30px Inter, sans-serif`;
    context.fillText(fitted(context, link.detail, canvas.width - 56), 28, 154);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The name plate over a connection; it always turns to the camera, so it can be read from everywhere. */
export function LinkLabel({ link, colors, y, hovered, scale = 1 }: { link: OfficeLink; colors: WorldColors; y: number; hovered: boolean; scale?: number }) {
  const texture = useMemo(() => drawLabel(link, colors), [link, colors]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <Billboard position={[0, y, 0]} scale={scale}>
      <mesh position={[0, 0, -0.01]}>
        <planeGeometry args={[WIDTH + 0.06, HEIGHT + 0.06]} />
        <meshBasicMaterial color={hovered ? colors.rooms.dev : colors.world["wood-dark"]} />
      </mesh>
      <mesh>
        <planeGeometry args={[WIDTH, HEIGHT]} />
        <meshBasicMaterial map={texture} />
      </mesh>
    </Billboard>
  );
}
