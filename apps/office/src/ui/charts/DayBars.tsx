"use client";

import { Bar, BarChart, CartesianGrid, ChartContainer, ChartTooltip, ChartTooltipContent, XAxis, YAxis, type ChartConfig } from "@ugur/ui/charts";
import { amount, dayLabel, type Unit } from "@/src/lib/format";
import type { DaySeries } from "./DayChart";

/** The drawing part of DayChart; loaded on its own, because it brings the chart library. */
export default function DayBars({ days, series, unit }: { days: string[]; series: DaySeries[]; unit: Unit }) {
  const config: ChartConfig = Object.fromEntries(series.map((entry) => [entry.key, { label: entry.label }]));
  const data = days.map((day, index) => ({ day, ...Object.fromEntries(series.map((entry) => [entry.key, entry.values[index] ?? 0])) }));
  const last = series.length - 1;
  return (
    <ChartContainer config={config} className="aspect-auto h-full w-full">
      <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} accessibilityLayer>
        <CartesianGrid vertical={false} strokeDasharray="2 4" />
        <XAxis dataKey="day" tickFormatter={dayLabel} tickLine={false} axisLine={false} tickMargin={6} minTickGap={24} />
        <YAxis width={64} tickLine={false} axisLine={false} tickFormatter={(value: number) => amount(value, unit)} />
        <ChartTooltip
          cursor={{ fillOpacity: 0.4 }}
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => {
                const day = String((payload?.[0]?.payload as { day?: string } | undefined)?.day ?? "");
                const index = days.indexOf(day);
                return `${dayLabel(day)} · ${amount(series.reduce((sum, entry) => sum + (entry.values[index] ?? 0), 0), unit)}`;
              }}
              formatter={(value, name, item) =>
                Number(value) && series.length > 1 ? (
                  <span className="flex w-full items-center gap-2">
                    <svg aria-hidden viewBox="0 0 8 8" className="size-2 shrink-0">
                      <rect width="8" height="8" rx="2" fill={String(item.color)} />
                    </svg>
                    <span className="flex-1 text-muted-foreground">{series.find((entry) => entry.key === name)?.label ?? name}</span>
                    <span className="font-mono tabular-nums">{amount(Number(value), unit)}</span>
                  </span>
                ) : null
              }
            />
          }
        />
        {series.map((entry, index) => (
          <Bar
            key={entry.key}
            dataKey={entry.key}
            stackId="day"
            fill={`hsl(var(--${entry.color}))`}
            stroke="hsl(var(--background))"
            strokeWidth={series.length > 1 ? 1 : 0}
            radius={index === last ? [3, 3, 0, 0] : 0}
            maxBarSize={36}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ChartContainer>
  );
}
