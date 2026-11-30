"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { CanvasTexture, type Mesh, type MeshBasicMaterial, SRGBColorSpace } from "three";
import type { Room } from "../../world/floorplan";
import { rotate } from "../../world/geometry";
import { APOTHEM, CIRCUMRADIUS } from "../../world/hex";
import type { OfficeSimulation } from "../../world/simulation";
import type { WorldColors } from "./palette";

interface RoomMarkProps {
  room: Room;
  simulation: OfficeSimulation;
  colors: WorldColors;
}

const LABEL_WIDTH = 3.12;
const LABEL_HEIGHT = 0.6;

function labelTexture(text: string, style: string): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1040;
  canvas.height = 200;
  const context = canvas.getContext("2d");
  if (context) {
    context.font = `700 104px "Playfair Display", serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = style;
    context.fillText(text, 520, 104);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The room's name on the floor by its door, and a line along the walls that lights up while somebody works here. */
export function RoomMark({ room, simulation, colors }: RoomMarkProps) {
  const line = useRef<MeshBasicMaterial>(null);
  const name = useRef<Mesh>(null);
  const texture = useMemo(() => labelTexture(room.label, colors.app.foreground.getStyle()), [room.label, colors]);
  useEffect(() => () => texture.dispose(), [texture]);

  useFrame(({ camera }, delta) => {
    // The name always reads from where the camera is.
    if (name.current) name.current.rotation.z = Math.atan2(camera.matrixWorld.elements[8] ?? 0, camera.matrixWorld.elements[10] ?? 1);
    if (!line.current) return;
    const goal = simulation.isRoomBusy(room.id) ? 0.95 : 0.22;
    line.current.opacity += (goal - line.current.opacity) * (1 - Math.exp(-3 * Math.min(delta, 0.1)));
  });

  // In front of the furniture, on the side of the forum; the forum itself is named at its southern door.
  const spot = room.kind === "forum" ? { x: 1.5, z: 1.75 } : rotate({ x: 0, z: APOTHEM - 1.9 }, room.pose.yaw);
  return (
    <group position={[room.center.x, 0, room.center.z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.018, 0]}>
        <ringGeometry args={[CIRCUMRADIUS - 0.34, CIRCUMRADIUS - 0.26, 6, 1, Math.PI / 6]} />
        <meshBasicMaterial ref={line} color={colors.rooms[room.kind]} transparent opacity={0.22} depthWrite={false} />
      </mesh>
      <mesh ref={name} rotation={[-Math.PI / 2, 0, 0]} position={[spot.x, 0.034, spot.z]}>
        <planeGeometry args={[LABEL_WIDTH, LABEL_HEIGHT]} />
        <meshBasicMaterial map={texture} transparent opacity={0.7} depthWrite={false} />
      </mesh>
    </group>
  );
}
