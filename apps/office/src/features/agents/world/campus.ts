import type { LinkKind } from "../links";
import type { Floorplan, Room } from "./floorplan";
import { place, type Pose2, type Vec2 } from "./geometry";
import { APOTHEM } from "./hex";
import type { RoomKind } from "./rooms";

/**
 * The yard around the building: every connection stands outside the room whose work it serves, behind its back wall,
 * and is wired into it. New connections take the next place outward, so the yard grows with the company.
 */
export const YARD_OF: Record<LinkKind, RoomKind> = {
  repository: "dev",
  server: "server",
  computer: "server",
  cloud: "server",
  tool: "planning",
  device: "command",
};

export interface CampusItem extends Pose2 {
  id: string;
  kind: LinkKind;
  /** Where its cable goes into the building: the middle of the back wall, a little apart for each. */
  plug: Vec2;
}

export interface Campus {
  items: CampusItem[];
  /** Building and yards together, for the camera. */
  bounds: Floorplan["bounds"];
}

const PER_ROW = 3;
const SPACING = 2;
/** From the back wall to the first row, and from row to row. */
const FIRST = 1.8;
const ROW = 2.4;

/** The room of a kind furthest out: the dev floor grows outward, and its yard goes with it. */
function outermost(plan: Floorplan, kind: RoomKind): Room | null {
  const rooms = plan.rooms.filter((room) => room.kind === kind);
  return rooms.reduce<Room | null>((far, room) => (!far || Math.hypot(room.center.x, room.center.z) > Math.hypot(far.center.x, far.center.z) ? room : far), null);
}

/** Places the connections in the yards of their rooms, row by row, in the order given. */
export function layCampus(plan: Floorplan, links: readonly { id: string; kind: LinkKind }[]): Campus {
  const yards = new Map<RoomKind, { id: string; kind: LinkKind }[]>();
  for (const link of links) {
    const yard = YARD_OF[link.kind];
    yards.set(yard, [...(yards.get(yard) ?? []), link]);
  }
  const items: CampusItem[] = [];
  for (const [kind, list] of yards) {
    const room = outermost(plan, kind);
    if (!room) continue;
    list.forEach((link, index) => {
      const row = Math.floor(index / PER_ROW);
      const inRow = Math.min(PER_ROW, list.length - row * PER_ROW);
      const along = (index % PER_ROW - (inRow - 1) / 2) * SPACING;
      // In the room's frame the back wall lies at -z; yaw 0 faces the room.
      const pose = place(room.pose, { x: along, z: -(APOTHEM + FIRST + row * ROW), yaw: 0 });
      const wall = place(room.pose, { x: along * 0.35, z: -APOTHEM - 0.1 });
      items.push({ id: link.id, kind: link.kind, ...pose, plug: { x: wall.x, z: wall.z } });
    });
  }
  const margin = 1.2;
  const bounds = items.reduce(
    (box, item) => ({ minX: Math.min(box.minX, item.x - margin), maxX: Math.max(box.maxX, item.x + margin), minZ: Math.min(box.minZ, item.z - margin), maxZ: Math.max(box.maxZ, item.z + margin) }),
    { ...plan.bounds },
  );
  return { items, bounds };
}
