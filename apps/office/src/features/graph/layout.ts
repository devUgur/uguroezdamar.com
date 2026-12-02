import type { Neighbor } from "./types";

/**
 * Where the neighbours of a node stand in the picture: the direct ones on an inner ring, those two steps away on an
 * outer ring, each in the sector of the node it hangs on. Pure, so the picture can be drawn on the server and tested.
 */
export interface Placed {
  neighbor: Neighbor;
  x: number;
  y: number;
  level: 1 | 2;
  /** Where the line to this node starts: the centre, or the direct neighbour it hangs on. */
  from: { x: number; y: number };
}

/** More would overlap; the list beside the picture names all of them. */
export const INNER = 18;
export const PER_PARENT = 4;

export function layout(neighbors: readonly Neighbor[], size: number): { placed: Placed[]; hidden: number } {
  const centre = size / 2;
  const at = (radius: number, angle: number) => ({ x: centre + radius * Math.cos(angle), y: centre + radius * Math.sin(angle) });
  const direct = neighbors.filter((neighbor) => !neighbor.via).slice(0, INNER);
  const sector = direct.length ? (2 * Math.PI) / direct.length : 0;
  const angles = new Map<string, number>();
  const placed: Placed[] = direct.map((neighbor, index) => {
    const angle = sector * index - Math.PI / 2;
    angles.set(neighbor.node.id, angle);
    return { neighbor, ...at(size * 0.25, angle), level: 1, from: { x: centre, y: centre } };
  });

  const children = new Map<string, Neighbor[]>();
  for (const neighbor of neighbors) {
    // A node two steps away that is also a direct neighbour is already in the picture.
    if (!neighbor.via || !angles.has(neighbor.via) || angles.has(neighbor.node.id)) continue;
    children.set(neighbor.via, [...(children.get(neighbor.via) ?? []), neighbor]);
  }
  const seen = new Set<string>();
  for (const [parent, list] of children) {
    const angle = angles.get(parent)!;
    const shown = list.filter((neighbor) => !seen.has(neighbor.node.id)).slice(0, PER_PARENT);
    shown.forEach((neighbor, index) => {
      seen.add(neighbor.node.id);
      // Spread inside the parent's sector, never over its edge into the next one.
      const offset = shown.length === 1 ? 0 : (index / (shown.length - 1) - 0.5) * sector * 0.8;
      placed.push({ neighbor, ...at(size * 0.43, angle + offset), level: 2, from: at(size * 0.25, angle) });
    });
  }
  const distinct = new Set(neighbors.map((neighbor) => neighbor.node.id)).size;
  return { placed, hidden: Math.max(0, distinct - new Set(placed.map((point) => point.neighbor.node.id)).size) };
}
