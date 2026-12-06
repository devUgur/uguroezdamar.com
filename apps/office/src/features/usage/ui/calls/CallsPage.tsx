import { listBox, Nothing, Notice } from "@/src/ui/parts";
import { getCalls, getOptions } from "../../queries";
import type { UsageQuery } from "../../types";
import { PeriodFilter } from "../PeriodFilter";
import { UsageFrame } from "../UsageFrame";
import { CallRow } from "./CallRow";

/** /settings/usage/calls: every model call, and how its cost comes about. */
export async function CallsPage({ query }: { query: UsageQuery }) {
  const [calls, options] = await Promise.all([getCalls(query), getOptions()]);
  return (
    <UsageFrame intro="Die letzten 200 Modellaufrufe. Aufklappen zeigt, wie sich die Kosten zusammensetzen; alle stehen im CSV.">
      <PeriodFilter path="/settings/usage/calls" query={query} projects={options.projects} agents={options.agents} now={Date.now()} />
      {calls.error ? <Notice tone="error">{calls.error}</Notice> : null}
      {calls.data?.length ? (
        <ul className={listBox}>
          {calls.data.map((call) => (
            <li key={call.id}>
              <CallRow call={call} />
            </li>
          ))}
        </ul>
      ) : calls.error ? null : (
        <Nothing>Keine Modellaufrufe im Zeitraum.</Nothing>
      )}
    </UsageFrame>
  );
}
