import { Stat } from "@/src/ui/parts";
import { ms, percent, tokens, usd } from "../../format";
import type { UsageSummary, WorkLimits } from "../../types";

/** The period in six numbers. */
export function Totals({ summary, limits }: { summary: UsageSummary; limits: WorkLimits | null }) {
  const { totals, runs } = summary;
  const saved = totals.uncachedUsd - totals.costUsd;
  const daily = limits ? (limits.tenant.dailyUsd ?? limits.defaults.tenant.dailyUsd) : 0;
  return (
    <section aria-label="Summen" className="grid grid-cols-2 gap-3 @3xl:grid-cols-3">
      <Stat label="Kosten im Zeitraum" value={usd(totals.costUsd)} hint={totals.calls ? `${usd(totals.costUsd / totals.calls)} je Aufruf` : undefined} />
      <Stat label="Heute" value={limits ? usd(limits.today.spentUsd) : "–"} hint={daily ? `${percent(limits?.today.spentUsd ?? 0, daily)} von ${usd(daily)} am Tag` : undefined} alert={daily > 0 && (limits?.today.spentUsd ?? 0) >= 0.8 * daily} />
      <Stat label="Der Cache spart" value={saved > 0 ? usd(saved) : "–"} hint={`${percent(totals.cacheReadTokens, totals.tokensIn)} der Eingabe kam aus dem Cache`} />
      <Stat label="Tokens ein / aus" value={`${tokens(totals.tokensIn)} / ${tokens(totals.tokensOut)}`} />
      <Stat label="Aufrufe" value={String(totals.calls)} hint={totals.errors ? `${totals.errors} fehlgeschlagen` : `Ø ${ms(totals.avgLatencyMs)}`} alert={totals.calls > 0 && totals.errors / totals.calls > 0.2} />
      <Stat label="Läufe" value={String(runs.runs)} hint={runs.running ? `${runs.running} laufen` : "keiner läuft"} />
    </section>
  );
}
