"use client";

import { useCallback, useState, type ReactNode } from "react";
import { useCursor } from "@react-three/drei";
import type { CanvasTexture, Vector3 } from "three";
import type { Fixture } from "../../../world/floorplan";
import { hidesRooms, WALL_HEIGHT } from "../architecture";
import type { WorldColors } from "../palette";
import { CutBelow, Sinking } from "../Sinking";

/** Meters of a face on the wall, and texture pixels per meter: sharp enough to read from the default camera. */
export const FACE = { width: 3.16, height: 1.38, px: 320 } as const;
const RIM = 0.05;

interface WallFaceProps {
  fixture: Fixture;
  texture: CanvasTexture;
  colors: WorldColors;
  onOpen: () => void;
  /** What moves in front of the face. */
  children?: ReactNode;
}

/** A drawn face on an outer wall; it goes with its wall, shows a rim under the pointer and opens with a click. */
export function WallFace({ fixture, texture, colors, onOpen, children }: WallFaceProps) {
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);
  const hidden = useCallback((camera: Vector3, target: Vector3) => hidesRooms({ x: -Math.sin(fixture.yaw), z: -Math.cos(fixture.yaw) }, { x: camera.x - target.x, z: camera.z - target.z }), [fixture]);
  return (
    <CutBelow height={0.25}>
      <Sinking depth={WALL_HEIGHT} hidden={hidden}>
        <group position={[fixture.x, fixture.y, fixture.z]} rotation={[0, fixture.yaw, 0]}>
          <mesh
            onClick={(event) => {
              event.stopPropagation();
              if (event.delta < 6) onOpen();
            }}
            onPointerOver={() => setHovered(true)}
            onPointerOut={() => setHovered(false)}
          >
            <planeGeometry args={[FACE.width, FACE.height]} />
            <meshBasicMaterial map={texture} />
          </mesh>
          {children}
          <mesh position={[0, 0, -0.004]} visible={hovered}>
            <planeGeometry args={[FACE.width + RIM * 2, FACE.height + RIM * 2]} />
            <meshBasicMaterial color={colors.rooms.dev} />
          </mesh>
        </group>
      </Sinking>
    </CutBelow>
  );
}
