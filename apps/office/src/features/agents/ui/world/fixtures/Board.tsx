"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useCursor } from "@react-three/drei";
import { CanvasTexture, SRGBColorSpace, type Vector3 } from "three";
import type { Fixture } from "../../../world/floorplan";
import { COLUMNS, type StatusCounts } from "../../board/board";
import { hidesRooms, WALL_HEIGHT } from "../architecture";
import type { WorldColors } from "../palette";
import { CutBelow, Sinking } from "../Sinking";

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
  // It hangs on a wall and goes with it.
  const hidden = useCallback((camera: Vector3, target: Vector3) => hidesRooms({ x: -Math.sin(fixture.yaw), z: -Math.cos(fixture.yaw) }, { x: camera.x - target.x, z: camera.z - target.z }), [fixture]);
  return (
    <CutBelow height={0.25}>
      <Sinking depth={WALL_HEIGHT} hidden={hidden}>
        <mesh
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
      </Sinking>
    </CutBelow>
  );
}
