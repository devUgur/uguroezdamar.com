import { cn } from "@ugur/core";
import type { GraphRow } from "../graph-layout";

/** Height of a row and width of a lane, in pixels; the row's h-7 matches. */
const ROW = 28;
const LANE = 14;
const MID = ROW / 2;
const x = (lane: number) => LANE / 2 + lane * LANE;

/** The lane colors from the chart tokens; literal class names, so Tailwind finds them. */
const STROKE = ["stroke-chart-1", "stroke-chart-2", "stroke-chart-3", "stroke-chart-4", "stroke-chart-5"] as const;
const FILL = ["fill-chart-1", "fill-chart-2", "fill-chart-3", "fill-chart-4", "fill-chart-5"] as const;

function path(kind: "through" | "in" | "out", lane: number, node: number): string {
  if (kind === "through") return `M ${x(lane)} 0 V ${ROW}`;
  if (kind === "in") return lane === node ? `M ${x(lane)} 0 V ${MID}` : `M ${x(lane)} 0 C ${x(lane)} ${MID * 0.8} ${x(node)} ${MID * 0.4} ${x(node)} ${MID}`;
  return lane === node ? `M ${x(node)} ${MID} V ${ROW}` : `M ${x(node)} ${MID} C ${x(node)} ${MID * 1.6} ${x(lane)} ${MID * 1.2} ${x(lane)} ${ROW}`;
}

/** One row of the commit graph: the lines crossing it and the commit's dot. */
export function GraphCell({ row, lanes }: { row: GraphRow; lanes: number }) {
  const width = Math.max(1, lanes) * LANE;
  return (
    <svg aria-hidden width={width} height={ROW} viewBox={`0 0 ${width} ${ROW}`} className="shrink-0 overflow-visible">
      {row.segments.map((segment, index) => (
        <path key={index} d={path(segment.kind, segment.lane, row.lane)} className={cn("fill-none stroke-2", STROKE[segment.color])} />
      ))}
      <circle cx={x(row.lane)} cy={MID} r={row.merge ? 3.5 : 4} className={cn(row.merge ? "fill-background stroke-2" : FILL[row.color], STROKE[row.color])} />
    </svg>
  );
}
