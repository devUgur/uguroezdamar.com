"use client";

import { memo, useCallback, useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { type Group, Vector3 } from "three";
import type { Floorplan } from "../../world/floorplan";
import type { MaterialSlot } from "../../world/parts";
import { architecture, hidesPlace, hidesRooms, WALL_HEIGHT, type PlacedParts, type WallGroup } from "./architecture";
import { Baked } from "./Baked";
import type { BakeItem } from "./bake";
import { lookedAt } from "./CameraRig";
import { slotColor, type WorldColors } from "./palette";

function toItem({ kind, pose, parts }: PlacedParts, colors: WorldColors): BakeItem {
  return { parts, pose, color: (slot: MaterialSlot) => slotColor(colors, slot, kind) };
}

/** Sinks its content into the floor and raises it again, in a quarter of a second; at once on the first frame. */
function Sinking({ hidden, children }: { hidden: (camera: Vector3, target: Vector3) => boolean; children: ReactNode }) {
  const root = useRef<Group>(null);
  const shown = useRef<number | null>(null);
  const target = useMemo(() => new Vector3(), []);
  useFrame(({ camera, controls }, delta) => {
    if (!root.current) return;
    const goal = hidden(camera.position, lookedAt(controls, target)) ? 0 : 1;
    const before = shown.current ?? goal;
    const next = Math.abs(goal - before) < 0.01 ? goal : before + (goal - before) * (1 - Math.exp(-12 * Math.min(delta, 0.1)));
    if (next === shown.current) return;
    shown.current = next;
    root.current.visible = next > 0.02;
    root.current.position.y = (next - 1) * WALL_HEIGHT;
  });
  return <group ref={root}>{children}</group>;
}

/** The upper walls of one direction: away while they stand between the camera and the rooms. */
const WallSide = memo(function WallSide({ group, colors }: { group: WallGroup; colors: WorldColors }) {
  const items = useMemo(() => group.walls.map((wall) => toItem(wall, colors)), [group, colors]);
  const hidden = useCallback((camera: Vector3, target: Vector3) => hidesRooms(group.normal, { x: camera.x - target.x, z: camera.z - target.z }), [group]);
  return (
    <Sinking hidden={hidden}>
      <Baked items={items} shadow />
    </Sinking>
  );
});

/** The glass between two rooms: away while it stands in front of what one looks at closely. */
const Partition = memo(function Partition({ placed, colors }: { placed: PlacedParts; colors: WorldColors }) {
  const items = useMemo(() => [toItem(placed, colors)], [placed, colors]);
  const hidden = useCallback((camera: Vector3, target: Vector3) => hidesPlace(placed.pose, target, camera), [placed]);
  return (
    <Sinking hidden={hidden}>
      <Baked items={items} shadow />
    </Sinking>
  );
});

/** Walls, floors' bases, garden and furniture: everything that never moves, baked once per floor plan and theme. */
export const Building = memo(function Building({ plan, colors }: { plan: Floorplan; colors: WorldColors }) {
  const built = useMemo(() => architecture(plan), [plan]);
  const items = useMemo(() => [...built.fixed, ...plan.furniture.map(({ kind, pose, piece }) => ({ kind, pose, parts: piece.parts }))].map((placed) => toItem(placed, colors)), [built, plan, colors]);
  return (
    <>
      <Baked items={items} shadow />
      {built.groups.map((group) => (
        <WallSide key={group.key} group={group} colors={colors} />
      ))}
      {built.partitions.map((placed) => (
        <Partition key={`${placed.pose.x},${placed.pose.z}`} placed={placed} colors={colors} />
      ))}
    </>
  );
});
