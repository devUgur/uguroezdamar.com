import { cn } from "@ugur/core";
import { span, type Timeline } from "../timeline";

const WIDTH = 1000;
const LABEL = 250;
const ROW = 20;
const TOP = 24;
const TICKS = [0, 0.25, 0.5, 0.75, 1];

const short = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * The run as a picture: one row per call, a bar from its start to its end. Shows at a glance where the time went:
 * waiting for a model, a slow tool, or the gaps between them. The list below has every call in words, so the drawing
 * is hidden from screen readers.
 */
export function RunTimeline({ timeline }: { timeline: Timeline }) {
  const { bars, totalMs, hidden } = timeline;
  if (!bars.length) return null;
  const track = WIDTH - LABEL - 10;
  const x = (ms: number) => LABEL + (ms / totalMs) * track;
  const height = TOP + bars.length * ROW + 6;
  return (
    <figure className="overflow-hidden rounded-lg border border-border/60 bg-card/60">
      <svg viewBox={`0 0 ${WIDTH} ${height}`} aria-hidden="true" className="block h-auto w-full text-[11px]">
        {TICKS.map((tick) => (
          <g key={tick}>
            <line x1={x(totalMs * tick)} y1={TOP - 6} x2={x(totalMs * tick)} y2={height} className="stroke-border/60" />
            <text x={x(totalMs * tick)} y={12} textAnchor={tick === 0 ? "start" : tick === 1 ? "end" : "middle"} className="fill-muted-foreground">
              {span(totalMs * tick)}
            </text>
          </g>
        ))}
        {bars.map((bar, index) => {
          const y = TOP + index * ROW;
          return (
            <g key={bar.key}>
              <title>{`${bar.kind === "model" ? "Modell" : "Werkzeug"} ${bar.label}: ab ${span(bar.startMs)}, ${span(bar.durationMs)}${bar.ok ? "" : ", fehlgeschlagen"}`}</title>
              <text x={LABEL - 8} y={y + 13} textAnchor="end" className={cn(bar.ok ? "fill-foreground/80" : "fill-destructive")}>
                {short(bar.label, 34)}
              </text>
              <rect x={x(bar.startMs)} y={y + 3} width={Math.max(3, (bar.durationMs / totalMs) * track)} height={ROW - 8} rx={2} className={cn(!bar.ok ? "fill-destructive" : bar.kind === "model" ? "fill-chart-1" : "fill-chart-4")} />
            </g>
          );
        })}
      </svg>
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/60 px-3 py-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-xs bg-chart-1" />
          Modell
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-xs bg-chart-4" />
          Werkzeug
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-xs bg-destructive" />
          fehlgeschlagen
        </span>
        <span>gesamt {span(totalMs)}</span>
        {hidden ? <span>{hidden} weitere Aufrufe nur in der Liste</span> : null}
      </figcaption>
    </figure>
  );
}
