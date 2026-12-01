import { Suspense } from "react";
import { Notice } from "@/src/ui/parts";
import { accountsAttention, infraAttention, limitsAttention } from "../../attention";
import { getAccounts, getInfra, getLimits, getOptions, getSummary } from "../../queries";
import type { UsageQuery, WorkLimits } from "../../types";
import { AttentionList } from "../AttentionList";
import { PeriodFilter } from "../PeriodFilter";
import { UsageFrame } from "../UsageFrame";
import { SpendExplorer } from "./SpendExplorer";
import { Totals } from "./Totals";

/** Waits for Cloudflare and the providers, so it comes after the rest of the page. */
async function Hints({ limits, now }: { limits: WorkLimits | null; now: number }) {
  const [accounts, infra] = await Promise.all([getAccounts(), getInfra()]);
  return <AttentionList items={[...limitsAttention(limits), ...accountsAttention(accounts), ...infraAttention(infra, now)]} />;
}

/** /settings/usage: what the agents cost, and by whom. */
export async function OverviewPage({ query }: { query: UsageQuery }) {
  const now = Date.now();
  const [summary, limits, options] = await Promise.all([getSummary(query), getLimits(), getOptions()]);
  return (
    <UsageFrame intro="Jeder Modellaufruf mit dem Preis, der in dem Moment galt, Cache und Nebenzeit eingerechnet. Es ist eine Rechnung aus Listenpreisen, nicht die des Anbieters. Läufe über dein Claude-Abo kosten hier 0 $.">
      {summary.error ? <Notice tone="error">{summary.error}</Notice> : null}
      <Suspense fallback={<AttentionList items={limitsAttention(limits.data)} />}>
        <Hints limits={limits.data} now={now} />
      </Suspense>
      <PeriodFilter path="/settings/usage" query={query} projects={options.projects} agents={options.agents} now={now} />
      {summary.data ? (
        <>
          <Totals summary={summary.data} limits={limits.data} />
          <SpendExplorer summary={summary.data} />
        </>
      ) : null}
    </UsageFrame>
  );
}
