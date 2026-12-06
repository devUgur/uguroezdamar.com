"use client";

import { memo, useCallback, useMemo } from "react";
import type { Vector3 } from "three";
import type { Floorplan } from "../../world/floorplan";
import type { MaterialSlot } from "../../world/parts";
import { architecture, hidesPlace, hidesRooms, WALL_HEIGHT, type PlacedParts, type WallGroup } from "./architecture";
import { Baked } from "./Baked";
import type { BakeItem } from "./bake";
import { slotColor, type WorldColors } from "./palette";
import { CutBelow, Sinking } from "./Sinking";

/** Just inside the low walls that always stand: what sinks disappears in them. */
const WALL_CUT = 0.25;
const PARTITION_CUT = 0.57;

function toItem({ kind, pose, parts }: PlacedParts, colors: WorldColors): BakeItem {
  return { parts, pose, color: (slot: MaterialSlot) => slotColor(colors, slot, kind) };
}

/** The upper walls of one direction: away while they stand between the camera and the rooms. */
const WallSide = memo(function WallSide({ group, colors }: { group: WallGroup; colors: WorldColors }) {
  const items = useMemo(() => group.walls.map((wall) => toItem(wall, colors)), [group, colors]);
  const hidden = useCallback((camera: Vector3, target: Vector3) => hidesRooms(group.normal, { x: camera.x - target.x, z: camera.z - target.z }), [group]);
  return (
    <Sinking depth={WALL_HEIGHT} hidden={hidden}>
      <Baked items={items} shadow />
    </Sinking>
  );
});

/** The glass between two rooms: away while it stands in front of what one looks at closely. */
const Partition = memo(function Partition({ placed, colors }: { placed: PlacedParts; colors: WorldColors }) {
  const items = useMemo(() => [toItem(placed, colors)], [placed, colors]);
  const hidden = useCallback((camera: Vector3, target: Vector3) => hidesPlace(placed.pose, target, camera), [placed]);
  return (
    <Sinking depth={WALL_HEIGHT} hidden={hidden}>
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
      <CutBelow height={WALL_CUT}>
        {built.groups.map((group) => (
          <WallSide key={group.key} group={group} colors={colors} />
        ))}
      </CutBelow>
      <CutBelow height={PARTITION_CUT}>
        {built.partitions.map((placed) => (
          <Partition key={`${placed.pose.x},${placed.pose.z}`} placed={placed} colors={colors} />
        ))}
      </CutBelow>
    </>
  );
});
