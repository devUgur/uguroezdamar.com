"use client";

import { GaugeIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@ugur/ui";
import { compactTokens, type TranscriptTotals } from "../transcript/transcript";

const number = (value: number) => value.toLocaleString("de-DE");
const dollars = (value: number) => `${value.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: value < 0.1 ? 3 : 2 })} $`;

/**
 * What this conversation used so far, in words one reads at a glance: tokens and cost. The breakdown is in the tooltip.
 * Counted over the steps that are loaded; runs over a subscription count tokens but no dollars.
 */
export function ChatUsage({ totals, short = false, className }: { totals: TranscriptTotals; /** In a bar: only the number, with a sign. */ short?: boolean; className?: string }) {
  const tokens = totals.tokensIn + totals.tokensOut;
  if (!tokens) return null;
  const rows: [string, string][] = [
    ["Gelesen", `${number(totals.tokensIn)} Tokens`],
    ["Geschrieben", `${number(totals.tokensOut)} Tokens`],
    ["Modellschritte", number(totals.steps)],
    ["Werkzeugaufrufe", number(totals.tools)],
    ["Kosten", totals.costUsd > 0 ? dollars(totals.costUsd) : "keine berechnet"],
  ];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className={cn("h-7 shrink-0 gap-1 px-1.5 text-xs font-normal tabular-nums text-muted-foreground", className)}>
          {short ? <GaugeIcon aria-hidden className="size-3.5" /> : null}
          {compactTokens(tokens)}
          {short ? null : " Tokens"}
          {totals.costUsd > 0 && !short ? <span className="text-foreground/80">· {dollars(totals.costUsd)}</span> : null}
          <span className="sr-only">{short ? " Tokens" : ""}. {rows.map(([label, value]) => `${label}: ${value}`).join(", ")}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" className="flex flex-col gap-1.5 py-2">
        <p className="font-medium">Verbrauch in diesem Gespräch</p>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 tabular-nums">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="opacity-70">{label}</dt>
              <dd className="text-right">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="opacity-70">Gezählt über die geladenen Schritte.</p>
      </TooltipContent>
    </Tooltip>
  );
}
