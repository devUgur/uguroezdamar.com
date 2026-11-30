import { Meter, Nothing } from "@/src/ui/parts";
import { usd } from "../format";
import type { UsageDay } from "../types";

/** Cost per day as bars, with the exact value beside each. */
export function DailyBars({ days }: { days: UsageDay[] }) {
  if (!days.length) return <Nothing>Keine Aufrufe im Zeitraum.</Nothing>;
  const max = Math.max(...days.map((day) => Number(day.costUsd)), 0.000001);
  return (
    <ol className="flex flex-col gap-1.5">
      {days.map((day) => (
        <li key={day.day} className="grid grid-cols-[3.5rem_1fr_5rem] items-center gap-3 text-xs @2xl:grid-cols-[3.5rem_1fr_5rem_6rem]">
          <span className="font-mono text-muted-foreground">{new Date(`${day.day}T00:00:00Z`).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "UTC" })}</span>
          <Meter label={`Kosten am ${day.day}`} share={Number(day.costUsd) / max} />
          <span className="text-right font-mono">{usd(day.costUsd)}</span>
          <span className="hidden text-right text-muted-foreground @2xl:inline">{day.calls} Aufrufe</span>
        </li>
      ))}
    </ol>
  );
}
