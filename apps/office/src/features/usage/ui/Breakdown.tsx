import { Block, Nothing, Table } from "@/src/ui/parts";
import { percent, tokens, usd } from "../format";
import type { UsageGroup } from "../types";

/** Cost, calls and tokens per agent, model, project or provider. */
export function Breakdown({ title, rows, totalUsd }: { title: string; rows: UsageGroup[]; totalUsd: number }) {
  return (
    <Block title={title}>
      {rows.length ? (
        <Table caption={title} columns={[{ label: "Name" }, { label: "Kosten", right: true }, { label: "Anteil", right: true }, { label: "Aufrufe", right: true }, { label: "Tokens", right: true }]}>
          {rows.map((row) => (
            <tr key={row.key ?? "none"}>
              <td className="max-w-40 truncate">{row.label ?? row.key ?? "ohne"}</td>
              <td className="text-right font-mono text-xs whitespace-nowrap">{usd(row.costUsd)}</td>
              <td className="text-right text-xs text-muted-foreground">{percent(row.costUsd, totalUsd)}</td>
              <td className="text-right text-xs">
                {row.calls}
                {row.errors ? <span className="text-destructive"> ({row.errors} Fehler)</span> : null}
              </td>
              <td className="text-right text-xs whitespace-nowrap text-muted-foreground">
                {tokens(row.tokensIn)} / {tokens(row.tokensOut)}
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <Nothing>Keine Aufrufe im Zeitraum.</Nothing>
      )}
    </Block>
  );
}
