import { cn } from "@ugur/core";
import { compactTokens, type TranscriptTotals } from "./transcript";

interface TokenMeterProps {
  totals: TranscriptTotals;
  className?: string;
}

/** Tokens in and out and the cost of everything in view; runs over a subscription count tokens but no dollars. */
export function TokenMeter({ totals, className }: TokenMeterProps) {
  if (!totals.tokensIn && !totals.tokensOut) return null;
  const cost = totals.costUsd > 0 ? ` · ${totals.costUsd.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: totals.costUsd < 0.1 ? 3 : 2 })} $` : "";
  return (
    <span
      className={cn("font-mono text-xs tabular-nums text-muted-foreground", className)}
      title={`${totals.tokensIn.toLocaleString("de-DE")} Tokens gelesen, ${totals.tokensOut.toLocaleString("de-DE")} geschrieben, ${totals.steps} Modellschritte, ${totals.tools} Werkzeugaufrufe`}
    >
      ↑ {compactTokens(totals.tokensIn)} · ↓ {compactTokens(totals.tokensOut)}
      {cost}
    </span>
  );
}
