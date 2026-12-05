import { CHART_COLORS, type ChartColor, type DaySeries } from "@/src/ui/charts/DayChart";
import type { UsageGroup } from "./types";

/** So many get a color of their own; the rest is drawn together in gray. */
const SHOWN = 4;

export const groupKey = (group: UsageGroup): string => group.key ?? "none";

/** The color of each group: by cost, the same in the chart and in the list. */
export function colorsOf(groups: UsageGroup[]): Map<string, ChartColor> {
  const paid = groups.filter((group) => group.costUsd > 0);
  return new Map(groups.map((group) => [groupKey(group), CHART_COLORS[paid.length <= CHART_COLORS.length || paid.indexOf(group) < SHOWN ? paid.indexOf(group) : -1] ?? "chart-rest"]));
}

/** The groups as series of the chart. */
export function seriesOf(groups: UsageGroup[], days: string[]): DaySeries[] {
  const colors = colorsOf(groups);
  const paid = groups.filter((group) => group.costUsd > 0);
  const own = paid.filter((group) => colors.get(groupKey(group)) !== "chart-rest");
  const rest = paid.filter((group) => colors.get(groupKey(group)) === "chart-rest");
  // Recharts reads a dot or slash in a key as a path, so series are numbered.
  const series: DaySeries[] = own.map((group, index) => ({ key: `s${index}`, label: group.label ?? groupKey(group), color: colors.get(groupKey(group)) ?? "chart-rest", values: group.costPerDay }));
  if (rest.length) series.push({ key: "rest", label: `${rest.length} weitere`, color: "chart-rest", values: days.map((_, index) => rest.reduce((sum, group) => sum + (group.costPerDay[index] ?? 0), 0)) });
  return series;
}
