import { listBox, Nothing, Notice } from "@/src/ui/parts";
import { getOptions, getRuns } from "../../queries";
import type { UsageQuery } from "../../types";
import { PeriodFilter } from "../PeriodFilter";
import { UsageFrame } from "../UsageFrame";
import { RunRow } from "./RunRow";

/** /settings/usage/runs: what the agents did, run by run. */
export async function RunsPage({ query }: { query: UsageQuery }) {
  const [runs, options] = await Promise.all([getRuns(query), getOptions()]);
  return (
    <UsageFrame intro="Jeder Lauf eines Mitarbeiters, der neueste zuerst. Aufklappen zeigt die Schritte mit Tokens und Kosten.">
      <PeriodFilter path="/settings/usage/runs" query={query} projects={options.projects} agents={options.agents} now={Date.now()} />
      {runs.error ? <Notice tone="error">{runs.error}</Notice> : null}
      {runs.data?.length ? (
        <ul className={listBox}>
          {runs.data.map((run) => (
            <li key={run.id}>
              <RunRow run={run} />
            </li>
          ))}
        </ul>
      ) : runs.error ? null : (
        <Nothing>Keine Läufe im Zeitraum.</Nothing>
      )}
    </UsageFrame>
  );
}
