import Link from "next/link";
import { Foldout } from "@/src/ui/Foldout";
import { textLink } from "@/src/ui/parts";
import { ms, percent, PRICE_SOURCE, PRICE_TIER, time, tokens, usd } from "../../format";
import type { ModelCallRow } from "../../types";

function Line({ label, amount, price }: { label: string; amount: number; price: number | null }) {
  return (
    <tr>
      <th scope="row" className="py-1 pr-4 text-left font-normal text-muted-foreground">
        {label}
      </th>
      <td className="py-1 pr-4 text-right font-mono tabular-nums">{tokens(amount)}</td>
      <td className="py-1 pr-4 text-right font-mono tabular-nums text-muted-foreground">{price === null ? "–" : `${usd(price)} je Mio.`}</td>
      <td className="py-1 text-right font-mono tabular-nums">{price === null ? "–" : usd((amount * price) / 1_000_000)}</td>
    </tr>
  );
}

/** One model call: folded who, what and how much; unfolded how its cost comes about. */
export function CallRow({ call }: { call: ModelCallRow }) {
  const fresh = Math.max(0, call.tokensIn - call.cacheReadTokens - call.cacheWriteTokens);
  const saved = call.uncachedUsd - call.costUsd;
  return (
    <Foldout
      summary={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="min-w-0 flex-1 basis-40">
            <span className="block truncate">{call.agent ?? "–"}</span>
            <span className="block truncate font-mono text-xs text-muted-foreground">
              {call.provider}/{call.model}
            </span>
          </span>
          <span className="w-28 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
            {time(call.ts)}
            <span className="block">{ms(call.latencyMs)}</span>
          </span>
          <span className="w-32 shrink-0 text-right font-mono text-xs whitespace-nowrap tabular-nums">
            {call.status === "error" ? <span className="text-destructive">Fehler</span> : usd(call.costUsd)}
            <span className="block text-muted-foreground">
              {tokens(call.tokensIn)} / {tokens(call.tokensOut)}
            </span>
          </span>
        </span>
      }
    >
      <div className="flex flex-col gap-3 text-xs">
        {call.error ? <p className="break-words text-destructive">{call.error}</p> : null}
        {call.status === "ok" ? (
          <div className="overflow-x-auto">
            <table className="w-full max-w-xl">
              <caption className="sr-only">So entstehen die Kosten</caption>
              <tbody>
                <Line label="Eingabe, neu" amount={fresh} price={call.inputUsdPerM} />
                {call.cacheReadTokens ? <Line label="Eingabe aus dem Cache" amount={call.cacheReadTokens} price={call.cacheReadUsdPerM ?? call.inputUsdPerM} /> : null}
                {call.cacheWriteTokens ? <Line label="In den Cache geschrieben" amount={call.cacheWriteTokens} price={null} /> : null}
                <Line label="Ausgabe" amount={call.tokensOut} price={call.outputUsdPerM} />
              </tbody>
            </table>
          </div>
        ) : null}
        <p className="text-muted-foreground">
          {[PRICE_SOURCE[call.priceSource] ?? call.priceSource, PRICE_TIER[call.priceTier ?? ""] ?? "", saved > 0 ? `Cache spart ${usd(saved)} (${percent(saved, call.uncachedUsd)})` : "", call.projectId ?? "ohne Projekt", call.strictPolicy ? "strenge Datenrichtlinie" : ""].filter(Boolean).join(" · ")}
        </p>
        {call.runId ? (
          <Link href={`/settings/usage/runs/${call.runId}`} prefetch={false} className={`self-start ${textLink}`}>
            Zum Lauf, Schritt {call.step ?? "?"}
          </Link>
        ) : null}
      </div>
    </Foldout>
  );
}
