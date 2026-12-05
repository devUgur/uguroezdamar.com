import { cn } from "@ugur/core";
import { EDGE_LABEL, graphHref, NODE_NAME, NODE_TONE } from "../labels";
import { layout } from "../layout";
import type { GraphNode, GraphQuery, Neighbor, NodeType } from "../types";

const SIZE = 640;
const CENTRE = SIZE / 2;

/** The five families the colours stand for (labels.ts, NODE_TONE). */
const FAMILIES: [NodeType, string][] = [["task", "Arbeit"], ["agent", "Wer und wo"], ["run", "Läufe und Prüfungen"], ["commit", "Code"], ["doc", "Projekt und Doku"]];

const short = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * The neighbourhood of the chosen node as a picture, drawn on the server: direct neighbours on the inner ring, nodes
 * two steps away on the outer one, hanging on the neighbour they are reached through. A dashed line points at the
 * centre, a solid one away from it; hovering a node names the relation. The picture is for orientation: the list below
 * carries the same links for keyboards and screen readers, so the drawing is hidden from them.
 */
export function GraphMap({ projectId, query, center, neighbors }: { projectId: string; query: GraphQuery; center: GraphNode; neighbors: Neighbor[] }) {
  const { placed, hidden } = layout(neighbors, SIZE);
  return (
    <figure className="overflow-hidden rounded-lg border border-border/60 bg-card/60">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" className="mx-auto block h-auto w-full text-[11px]">
        {placed.map(({ neighbor, x, y, from, level }) => (
          <line
            key={`l-${level}-${neighbor.via ?? ""}-${neighbor.node.id}`}
            x1={from.x}
            y1={from.y}
            x2={x}
            y2={y}
            className={cn(level === 1 ? "stroke-border" : "stroke-border/60", neighbor.direction === "in" && "[stroke-dasharray:4_3]")}
          />
        ))}
        {placed.map(({ neighbor, x, y, level }) => (
          <a key={`n-${level}-${neighbor.node.id}`} href={graphHref(projectId, { ...query, type: undefined, q: undefined, node: neighbor.node.id })} tabIndex={-1}>
            <title>{`${EDGE_LABEL[neighbor.edge][neighbor.direction]}: ${NODE_NAME[neighbor.node.type]} „${neighbor.node.label}“`}</title>
            <circle cx={x} cy={y} r={level === 1 ? 7 : 5} className={cn(NODE_TONE[neighbor.node.type].fill, "transition-opacity hover:opacity-70")} />
            <text x={x} y={y + (y < CENTRE ? -11 : 17)} textAnchor="middle" className={level === 1 ? "fill-foreground/80" : "fill-muted-foreground"}>
              {short(neighbor.node.label, level === 1 ? 18 : 14)}
            </text>
          </a>
        ))}
        <circle cx={CENTRE} cy={CENTRE} r={12} className={NODE_TONE[center.type].fill} />
        <text x={CENTRE} y={CENTRE + 28} textAnchor="middle" className="fill-foreground text-[13px] font-medium">
          {short(center.label, 34)}
        </text>
      </svg>
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/60 px-3 py-2 text-xs text-muted-foreground">
        {FAMILIES.map(([type, label]) => (
          <span key={type} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={cn("size-2 rounded-full bg-current", NODE_TONE[type].text)} />
            {label}
          </span>
        ))}
        <span>durchgezogen: von hier aus · gestrichelt: zeigt hierher</span>
        {hidden ? <span>{hidden} weitere nur in der Liste</span> : null}
      </figcaption>
    </figure>
  );
}
