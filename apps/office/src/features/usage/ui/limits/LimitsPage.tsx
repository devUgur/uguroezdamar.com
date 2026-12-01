import { Suspense } from "react";
import { Skeleton } from "@ugur/ui";
import { Block, Notice } from "@/src/ui/parts";
import { getLimits, getOptions } from "../../queries";
import { UsageFrame } from "../UsageFrame";
import { Accounts } from "./Accounts";
import { Budgets } from "./Budgets";
import { OwnerLimits } from "./OwnerLimits";
import { RuntimeLimits } from "./RuntimeLimits";

/** /settings/usage/limits: everything that holds work back, from your budget to the runtime. */
export async function LimitsPage() {
  const [limits, options] = await Promise.all([getLimits(), getOptions()]);
  return (
    <UsageFrame intro="Alles, was Arbeit anhält. Ein erreichtes Limit stoppt neue Modellaufrufe und neue Tickets; was schon passiert ist, bleibt. Tage sind UTC-Tage.">
      {limits.error ? <Notice tone="error">{limits.error}</Notice> : null}
      {limits.data ? (
        <>
          <Block title="Deine Limits" hint="Für alles zusammen, und je Projekt zum Aufklappen. Leer heißt: Standard.">
            <OwnerLimits limits={limits.data} projects={options.projects} canManage={limits.canManage} />
          </Block>
          <div className="grid items-start gap-6 @4xl:grid-cols-2">
            <Block title="Tagesbudgets der Mitarbeiter">
              <Budgets budgets={limits.data.agents ?? []} />
            </Block>
            <div className="flex min-w-0 flex-col gap-6">
              <Block title="Guthaben bei den Anbietern" hint="Direkt gefragt, nicht berechnet.">
                <Suspense fallback={<Skeleton className="h-12 w-full" />}>
                  <Accounts />
                </Suspense>
              </Block>
              <Block title="Grenzen der Laufzeit" hint="Im Code festgelegt.">
                <RuntimeLimits limits={limits.data.runtime ?? []} />
              </Block>
            </div>
          </div>
        </>
      ) : null}
    </UsageFrame>
  );
}
