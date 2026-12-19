import { Suspense } from "react";
import { Skeleton } from "@ugur/ui";
import { Block, Notice } from "@/src/ui/parts";
import { getLimits, getOptions, getPlanRules } from "../../queries";
import { UsageFrame } from "../UsageFrame";
import { Accounts } from "./Accounts";
import { Budgets } from "./Budgets";
import { OwnerLimits } from "./OwnerLimits";
import { PlanRulesForm } from "./PlanRulesForm";
import { RuntimeLimits } from "./RuntimeLimits";

/** /settings/usage/limits: everything that holds work back, from your budget to the runtime. */
export async function LimitsPage({ project = null }: { project?: string | null }) {
  const [limits, options, rules] = await Promise.all([getLimits(), getOptions(), getPlanRules()]);
  // Inside of a project its own limits beside the firm's, which hold for it too (structure plan 3.5).
  const projects = project && options.projects.some(({ id }) => id === project) ? options.projects.filter(({ id }) => id === project) : options.projects;
  return (
    <UsageFrame intro="Alles, was Arbeit anhält. Ein erreichtes Limit stoppt neue Modellaufrufe und neue Tickets; was schon passiert ist, bleibt. Tage sind UTC-Tage.">
      {limits.error ? <Notice tone="error">{limits.error}</Notice> : null}
      {limits.data ? (
        <>
          <Block title="Deine Limits" hint="Für alles zusammen, und je Projekt zum Aufklappen. Leer heißt: Standard.">
            <OwnerLimits limits={limits.data} projects={projects} canManage={limits.canManage} />
          </Block>
          {rules ? (
            <Block title="Abos auf deinen Rechnern" hint="Wie viel die Plattform von deinen Abos nimmt und wann. Wie voll jedes Abo gerade ist, steht unter Aktivität.">
              <PlanRulesForm rules={rules} canManage={limits.canManage} />
            </Block>
          ) : null}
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
