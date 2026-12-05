import { Suspense } from "react";
import { Skeleton } from "@ugur/ui";
import { dayLabel, moment, usd } from "@/src/lib/format";
import { Block, Notice, Stat } from "@/src/ui/parts";
import { QuotaList } from "@/src/ui/quota/QuotaList";
import { infraAttention } from "../../attention";
import { getInfra } from "../../queries";
import { AttentionList } from "../AttentionList";
import { UsageFrame } from "../UsageFrame";
import { Queries } from "./Queries";

async function Infra() {
  const infra = await getInfra();
  if (!infra) return <Notice tone="error">Die verbundene Agenten-API kennt diese Ansicht noch nicht. Sie kommt mit dem nächsten Deploy der API.</Notice>;
  return (
    <>
      {infra.available ? null : <Notice tone="error">{infra.reason}</Notice>}
      <AttentionList items={infraAttention(infra, Date.now())} />
      <section aria-label="Plan" className="grid gap-3 @lg:grid-cols-2 @3xl:grid-cols-3">
        <Stat label="Plan" value={infra.plan?.label ?? "–"} hint={infra.plan?.syncedAt ? `abgeglichen ${moment(infra.plan.syncedAt)}` : "noch nicht abgeglichen"} />
        <Stat label="Kosten im Zeitraum" value={usd(infra.costUsd)} hint={`${usd(infra.plan?.usdPerMonth)} Grundpreis, der Rest ist Mehrverbrauch`} />
        <Stat label="Abrechnungszeitraum" value={infra.period ? `${dayLabel(infra.period.from)} – ${dayLabel(infra.period.to)}` : "–"} hint={infra.period ? `${Math.round(infra.period.elapsedShare * 100)} % vorbei` : undefined} />
      </section>
      <QuotaList quotas={infra.quotas} days={infra.days} />
      {infra.queries.length ? (
        <Block title="Teuerste Datenbankabfragen seit gestern" hint="Gelesene Zeilen gesamt, wie oft, und je Aufruf.">
          <Queries queries={infra.queries} />
        </Block>
      ) : null}
    </>
  );
}

/** /settings/usage/infrastructure: the host's limits, live from Cloudflare against the plan the CLI has read. */
export function InfraPage() {
  return (
    <UsageFrame intro="Was Cloudflare in diesem Abrechnungszeitraum gezählt hat, gegen die Mengen deines Plans. Die Zahlen sind höchstens fünf Minuten alt; den Plan gleicht die CLI ab (pnpm ugur cf sync --apply).">
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Infra />
      </Suspense>
    </UsageFrame>
  );
}
