"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { useCursor } from "@react-three/drei";
import { CanvasTexture, type Mesh, SRGBColorSpace, Vector3 } from "three";
import type { Fixture } from "../../../world/floorplan";
import { COLUMNS, type StatusCounts } from "../../board/board";
import { hidesRooms } from "../architecture";
import { lookedAt } from "../CameraRig";
import type { WorldColors } from "../palette";

/** What the wall board shows: the scope's title and its work per status. */
export interface OfficeWallBoard {
  title: string;
  counts: StatusCounts;
  onOpen: () => void;
}

interface BoardProps {
  fixture: Fixture;
  colors: WorldColors;
  board: OfficeWallBoard;
}

const WIDTH = 3.16;
const HEIGHT = 1.38;
/** Texture pixels per meter of board: sharp enough to read from the default camera. */
const PX = 320;

/** Draws title and work per status into a texture: plain WebGPU, no DOM layer over the canvas. */
function drawBoard({ title, counts }: OfficeWallBoard, { app }: WorldColors): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * PX;
  canvas.height = HEIGHT * PX;
  const context = canvas.getContext("2d");
  if (context) {
    const pad = 56;
    context.fillStyle = app.background.getStyle();
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = app.foreground.getStyle();
    context.font = `62px "Playfair Display", serif`;
    context.fillText(`Tafel · ${title}`.slice(0, 30), pad, pad + 46);
    const rowHeight = 60;
    const columnWidth = (canvas.width - pad * 2) / 2;
    COLUMNS.forEach((column, index) => {
      const x = pad + (index % 2) * columnWidth;
      const y = pad + 138 + Math.floor(index / 2) * rowHeight;
      const blocked = column.status === "blocked" && counts.blocked > 0;
      context.font = `42px Inter, sans-serif`;
      context.fillStyle = (blocked ? app.destructive : app["muted-foreground"]).getStyle();
      context.fillText(column.label, x, y);
      context.font = `46px "JetBrains Mono", monospace`;
      context.fillStyle = (blocked ? app.destructive : app.foreground).getStyle();
      const value = String(counts[column.status]);
      context.fillText(value, x + columnWidth - 70 - context.measureText(value).width, y);
    });
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The face of the planning room's board: counts of the current scope; a click opens the full board. */
export function Board({ fixture, colors, board }: BoardProps) {
  const texture = useMemo(() => drawBoard(board, colors), [board, colors]);
  useEffect(() => () => texture.dispose(), [texture]);
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);
  const mesh = useRef<Mesh>(null);
  const target = useMemo(() => new Vector3(), []);
  // It hangs on a wall and goes with it.
  useFrame(({ camera, controls }) => {
    if (!mesh.current) return;
    lookedAt(controls, target);
    mesh.current.visible = !hidesRooms({ x: -Math.sin(fixture.yaw), z: -Math.cos(fixture.yaw) }, { x: camera.position.x - target.x, z: camera.position.z - target.z });
  });
  return (
    <mesh
      ref={mesh}
      position={[fixture.x, fixture.y, fixture.z]}
      rotation={[0, fixture.yaw, 0]}
      onClick={(event) => {
        event.stopPropagation();
        if (event.delta < 6) board.onOpen();
      }}
      onPointerOver={() => setHovered(true)}
      onPointerOut={() => setHovered(false)}
    >
      <planeGeometry args={[WIDTH, HEIGHT]} />
      <meshBasicMaterial map={texture} />
    </mesh>
  );
}
