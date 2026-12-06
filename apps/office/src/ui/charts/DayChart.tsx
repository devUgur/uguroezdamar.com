"use client";

import dynamic from "next/dynamic";
import { cn } from "@ugur/core";
import { Skeleton } from "@ugur/ui";
import type { Unit } from "@/src/lib/format";

/** Categorical colors in a fixed order, checked for color blindness in both themes (globals.css); the rest is gray. */
export type ChartColor = "chart-1" | "chart-2" | "chart-3" | "chart-4" | "chart-5" | "chart-rest";
export const CHART_COLORS: readonly ChartColor[] = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"];

export interface DaySeries {
  key: string;
  label: string;
  color: ChartColor;
  values: number[];
}

/** The tokens as classes, spelled out so that Tailwind finds them. */
const SWATCH: Record<ChartColor, string> = {
  "chart-1": "bg-chart-1",
  "chart-2": "bg-chart-2",
  "chart-3": "bg-chart-3",
  "chart-4": "bg-chart-4",
  "chart-5": "bg-chart-5",
  "chart-rest": "bg-chart-rest",
};

export function Swatch({ color }: { color: ChartColor }) {
  return <span aria-hidden className={cn("size-2.5 shrink-0 rounded-[3px]", SWATCH[color])} />;
}

const DayBars = dynamic(() => import("./DayBars"), { ssr: false, loading: () => <Skeleton className="h-full w-full" /> });

/** Days without anything at the start would only squeeze the rest; two weeks stay, so a single day still has company. */
const MIN_DAYS = 14;

function withoutEmptyStart(days: string[], series: DaySeries[]): { days: string[]; series: DaySeries[] } {
  const first = days.findIndex((_, index) => series.some((entry) => (entry.values[index] ?? 0) > 0));
  const from = Math.max(0, Math.min(first < 0 ? 0 : first, days.length - MIN_DAYS));
  return from ? { days: days.slice(from), series: series.map((entry) => ({ ...entry, values: entry.values.slice(from) })) } : { days, series };
}

interface DayChartProps {
  /** What is drawn, for those who do not see it. */
  label: string;
  days: string[];
  series: DaySeries[];
  unit: Unit;
  className?: string;
}

/** Amounts per day as stacked bars. With more than one series it names them; the exact numbers stand in the list beside it. */
export function DayChart({ label, days, series, unit, className }: DayChartProps) {
  return (
    <figure className="flex min-w-0 flex-col gap-3">
      <div role="img" aria-label={label} className={cn("h-56 w-full min-w-0", className)}>
        <DayBars {...withoutEmptyStart(days, series)} unit={unit} />
      </div>
      {series.length > 1 ? (
        <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {series.map((entry) => (
            <span key={entry.key} className="flex min-w-0 items-center gap-1.5">
              <Swatch color={entry.color} />
              <span className="max-w-56 truncate">{entry.label}</span>
            </span>
          ))}
        </figcaption>
      ) : null}
    </figure>
  );
}
