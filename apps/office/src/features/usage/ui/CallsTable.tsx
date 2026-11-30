import Link from "next/link";
import { Nothing, Table, textLink } from "@/src/ui/parts";
import { ms, PRICE_SOURCE, time, tokens, usd } from "../format";
import type { ModelCallRow } from "../types";

const COLUMNS = [{ label: "Zeit" }, { label: "Mitarbeiter" }, { label: "Modell" }, { label: "Tokens", right: true }, { label: "Kosten", right: true }, { label: "Latenz", right: true }, { label: "Lauf" }];

/** The latest model calls: who, which model, what it cost and how long it took. */
export function CallsTable({ calls }: { calls: ModelCallRow[] }) {
  if (!calls.length) return <Nothing>Keine Modellaufrufe im Zeitraum.</Nothing>;
  return (
    <Table caption="Letzte Modellaufrufe" columns={COLUMNS}>
      {calls.map((call) => (
        <tr key={call.id} className="text-xs">
          <td className="whitespace-nowrap text-muted-foreground">{time(call.ts)}</td>
          <td>
            {call.agent ?? "–"}
            <span className="block text-muted-foreground">{call.projectId ?? "ohne Projekt"}</span>
          </td>
          <td className="max-w-64">
            <span className="block truncate font-mono">
              {call.provider}/{call.model}
            </span>
            {call.status === "error" ? (
              <span className="block truncate text-destructive" title={call.error ?? undefined}>
                {call.error ?? "Fehler"}
              </span>
            ) : (
              <span className="block truncate text-muted-foreground">
                {PRICE_SOURCE[call.priceSource] ?? call.priceSource}
                {call.strictPolicy ? " · streng" : ""}
              </span>
            )}
          </td>
          <td className="text-right whitespace-nowrap">
            {tokens(call.tokensIn)} / {tokens(call.tokensOut)}
          </td>
          <td className="text-right font-mono whitespace-nowrap">{usd(call.costUsd)}</td>
          <td className="text-right whitespace-nowrap text-muted-foreground">{ms(call.latencyMs)}</td>
          <td className="whitespace-nowrap">
            {call.runId ? (
              <Link href={`/settings/usage/runs/${call.runId}`} prefetch={false} className={textLink}>
                Schritt {call.step ?? "?"}
              </Link>
            ) : (
              "–"
            )}
          </td>
        </tr>
      ))}
    </Table>
  );
}
