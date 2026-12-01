import { cn } from "@ugur/core";
import { amount, percent } from "@/src/lib/format";
import { DayChart } from "@/src/ui/charts/DayChart";
import { Foldout } from "@/src/ui/Foldout";
import { Meter } from "@/src/ui/parts";
import { WINDOW, type QuotaState } from "./types";

function Fact({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-mono text-sm tabular-nums">{children}</dd>
    </div>
  );
}

function Summary({ quota }: { quota: QuotaState }) {
  return (
    <span className="flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between gap-3 text-sm">
        {quota.label}
        <span className={cn("font-mono text-xs tabular-nums", quota.warn && "text-destructive")}>{percent(quota.used, quota.limit)}</span>
      </span>
      <Meter label={`${quota.service}: ${quota.label}`} share={quota.share} warn={quota.warn} />
      <span className="text-xs tabular-nums text-muted-foreground">
        <span className="text-foreground">{amount(quota.used, quota.unit)}</span> von {amount(quota.limit, quota.unit)} {WINDOW[quota.window]}
      </span>
    </span>
  );
}

/** One limit of the host: folded how full it is, unfolded its days, who used it and what more would cost. */
export function QuotaRow({ quota, days }: { quota: QuotaState; days: string[] }) {
  return (
    <Foldout summary={<Summary quota={quota} />}>
      <div className="flex flex-col gap-4">
        <p className="text-xs text-muted-foreground">{quota.source}</p>
        <dl className="grid grid-cols-2 gap-3">
          {quota.window === "total" ? null : <Fact label="Heute">{amount(quota.today, quota.unit)}</Fact>}
          {quota.projected === null ? null : <Fact label="Monatsende bei gleichem Tempo">{amount(quota.projected, quota.unit)}</Fact>}
          <Fact label="Darüber">{quota.over ? `${amount(quota.over.usd, "usd")} je ${amount(quota.over.per, quota.unit)}` : "gesperrt bis zum nächsten Tag"}</Fact>
          {quota.over ? <Fact label="Mehrkosten bisher">{amount(quota.overUsd, "usd")}</Fact> : null}
        </dl>
        {quota.perDay.some((value) => value > 0) ? (
          <DayChart label={`${quota.service}: ${quota.label} je Tag`} days={days} unit={quota.unit} series={[{ key: "used", label: quota.label, color: "chart-1", values: quota.perDay }]} className="h-40" />
        ) : null}
        {quota.parts.length ? (
          <div className="flex flex-col gap-1">
            <h3 className="font-sans text-xs font-medium text-muted-foreground">Heute verbraucht von</h3>
            <ul className="flex flex-col divide-y divide-border/40 text-sm">
              {quota.parts.map((part) => (
                <li key={part.label} className="flex items-baseline justify-between gap-3 py-1.5">
                  <span className="min-w-0 truncate font-mono text-xs">{part.label}</span>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {amount(part.used, quota.unit)} · {percent(part.used, quota.today)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Foldout>
  );
}
