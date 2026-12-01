import { cn } from "@ugur/core";
import { graphHref, NODE_TONE } from "../labels";
import type { GraphNode, GraphQuery, Neighbor } from "../types";

const SIZE = 360;
const CENTER = SIZE / 2;
const RING = 130;
/** More would overlap; the list below names all of them. */
const SHOWN = 24;

const short = (text: string, max = 16) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * The direct neighbours on a ring around the chosen node, drawn on the server. A picture for orientation only: the
 * list beside it carries the same links for keyboards and screen readers, so the drawing is hidden from them.
 */
export function Neighborhood({ projectId, query, center, neighbors }: { projectId: string; query: GraphQuery; center: GraphNode; neighbors: Neighbor[] }) {
  const shown = neighbors.slice(0, SHOWN);
  const points = shown.map((neighbor, index) => {
    const angle = (2 * Math.PI * index) / shown.length - Math.PI / 2;
    return { neighbor, x: CENTER + RING * Math.cos(angle), y: CENTER + RING * Math.sin(angle) };
  });
  return (
    <div className="overflow-hidden rounded-lg border border-border/60 bg-card/60">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" className="mx-auto block h-auto w-full max-w-md text-[10px]">
        {points.map(({ neighbor, x, y }) => (
          <line key={`l-${neighbor.node.id}`} x1={CENTER} y1={CENTER} x2={x} y2={y} className={cn("stroke-border", neighbor.direction === "in" && "[stroke-dasharray:3_3]")} />
        ))}
        {points.map(({ neighbor, x, y }) => (
          <a key={neighbor.node.id} href={graphHref(projectId, { ...query, type: undefined, q: undefined, node: neighbor.node.id })} tabIndex={-1}>
            <circle cx={x} cy={y} r={6} className={cn(NODE_TONE[neighbor.node.type].fill, "transition-opacity hover:opacity-70")} />
            <text x={x} y={y + (y < CENTER ? -10 : 16)} textAnchor="middle" className="fill-muted-foreground">
              {short(neighbor.node.label)}
            </text>
          </a>
        ))}
        <circle cx={CENTER} cy={CENTER} r={10} className={NODE_TONE[center.type].fill} />
        <text x={CENTER} y={CENTER + 24} textAnchor="middle" className="fill-foreground font-medium">
          {short(center.label, 28)}
        </text>
      </svg>
      {neighbors.length > SHOWN ? <p className="px-3 pb-2 text-xs text-muted-foreground">Im Bild {SHOWN} von {neighbors.length}; die Liste nennt alle.</p> : null}
    </div>
  );
}
