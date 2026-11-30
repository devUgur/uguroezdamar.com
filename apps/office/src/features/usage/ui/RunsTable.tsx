import Link from "next/link";
import { Nothing, Table, textLink } from "@/src/ui/parts";
import { ms, RUN_STATUS, time, tokens, usd } from "../format";
import type { RunRow } from "../types";

const KIND: Record<RunRow["kind"], string> = { chat: "Chat", task: "Aufgabe", review: "QA-Prüfung" };
const COLUMNS = [{ label: "Start" }, { label: "Mitarbeiter" }, { label: "Art" }, { label: "Status" }, { label: "Schritte", right: true }, { label: "Tokens", right: true }, { label: "Kosten", right: true }, { label: "Dauer", right: true }];

/** Runs in the period, newest first; each opens its trace. */
export function RunsTable({ runs }: { runs: RunRow[] }) {
  if (!runs.length) return <Nothing>Keine Läufe im Zeitraum.</Nothing>;
  return (
    <Table caption="Läufe" columns={COLUMNS}>
      {runs.map((run) => (
        <tr key={run.id} className="text-xs">
          <td className="whitespace-nowrap">
            <Link href={`/settings/usage/runs/${run.id}`} prefetch={false} className={textLink}>
              {time(run.startedAt)}
            </Link>
          </td>
          <td>
            {run.agent}
            {run.projectId ? <span className="block text-muted-foreground">{run.projectId}</span> : null}
          </td>
          <td>{KIND[run.kind] ?? run.kind}</td>
          <td className={run.status === "failed" ? "text-destructive" : undefined}>{RUN_STATUS[run.status] ?? run.status}</td>
          <td className="text-right whitespace-nowrap">
            {run.steps} · {run.toolCalls} Werkzeuge
          </td>
          <td className="text-right whitespace-nowrap">
            {tokens(run.tokensIn)} / {tokens(run.tokensOut)}
          </td>
          <td className="text-right font-mono whitespace-nowrap">{usd(run.costUsd)}</td>
          <td className="text-right whitespace-nowrap text-muted-foreground">{run.endedAt ? ms(run.endedAt - run.startedAt) : "läuft"}</td>
        </tr>
      ))}
    </Table>
  );
}
