import { Block, Notice, Page, Stat } from "@/src/ui/parts";
import { ms, percent, tokens, usd } from "../format";
import type { Usage } from "../queries";
import type { UsageQuery } from "../types";
import { Breakdown } from "./Breakdown";
import { Budgets } from "./Budgets";
import { CallsTable } from "./CallsTable";
import { DailyBars } from "./DailyBars";
import { Filters } from "./Filters";
import { Limits } from "./Limits";
import { RunsTable } from "./RunsTable";

/** /settings/usage: every model call of the agents, the budgets and the owner's limits. */
export function UsagePage({ data, query }: { data: Usage; query: UsageQuery }) {
  const { summary } = data;
  const totals = summary?.totals;
  const total = Number(totals?.costUsd ?? 0);
  return (
    <Page title="Verbrauch & Limits" intro="Jeder Modellaufruf mit dem Preis, der in dem Moment galt: aus Tokens und Katalogpreisen berechnet, keine Rechnung des Anbieters. Läufe über dein Claude-Abo stehen hier mit 0 $.">
      {data.error ? <Notice tone="error">{data.error}</Notice> : null}
      {summary ? (
        <>
          <Block title="Limits" hint="Ein erreichtes Limit hält neue Modellaufrufe und neue Tickets an. Leer heißt: Standard.">
            <Limits limits={data.limits} projects={data.projects} canManage={data.canManage} />
          </Block>
          <Block title="Tagesbudgets der Mitarbeiter heute">
            <Budgets budgets={summary.budgets} />
          </Block>
          <Filters query={query} projects={data.projects} agents={data.agents} providers={summary.byProvider} exportHref={data.exportHref} />
          <section aria-label="Summen" className="grid gap-3 @xl:grid-cols-2 @4xl:grid-cols-5">
            <Stat label="Kosten" value={usd(total)} />
            <Stat label="Modellaufrufe" value={String(totals?.calls ?? 0)} hint={totals?.errors ? `${totals.errors} fehlgeschlagen` : undefined} />
            <Stat label="Tokens ein / aus" value={`${tokens(totals?.tokensIn)} / ${tokens(totals?.tokensOut)}`} hint={`Cache ${percent(Number(totals?.cacheReadTokens ?? 0), Number(totals?.tokensIn ?? 0))}`} />
            <Stat label="Läufe" value={String(summary.runs?.runs ?? 0)} hint={summary.runs?.running ? `${summary.runs.running} laufen` : undefined} />
            <Stat label="Ø Latenz" value={ms(totals?.avgLatencyMs)} />
          </section>
          <Block title="Kosten je Tag">
            <DailyBars days={summary.byDay} />
          </Block>
          <div className="grid items-start gap-6 @4xl:grid-cols-2">
            <Breakdown title="Nach Mitarbeiter" rows={summary.byAgent} totalUsd={total} />
            <Breakdown title="Nach Modell" rows={summary.byModel} totalUsd={total} />
            <Breakdown title="Nach Projekt" rows={summary.byProject} totalUsd={total} />
            <Breakdown title="Nach Anbieter" rows={summary.byProvider} totalUsd={total} />
          </div>
          <Block title="Läufe">
            <RunsTable runs={data.runs} />
          </Block>
          <Block title="Letzte Modellaufrufe">
            <CallsTable calls={data.calls} />
          </Block>
        </>
      ) : null}
    </Page>
  );
}
