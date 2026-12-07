import Link from "next/link";
import { Button } from "@ugur/ui";
import { projectFile } from "@/src/lib/scope";
import { ago, when } from "@/src/lib/time";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Block, Box, Notice, Page } from "@/src/ui/parts";
import { approveRun, cancelRun, resumeRun } from "../../factory-actions";
import type { FactoryRunData } from "../../factory-queries";
import { blockers, isMoving, runTitle, type FactoryRun } from "../../factory-types";
import { PlanList, ResourceList, StatusMark, StepList } from "./RunParts";
import { RunWatch } from "./RunWatch";

/** The plan before the approval: what will exist, what it costs, and what stands against it. */
function Plan({ run }: { run: FactoryRun }) {
  const teardown = run.kind === "teardown";
  return (
    <>
      <Block title={teardown ? "Was abgebaut wird" : "Was entsteht"} hint={teardown ? "Genau das, was im Inventar des Projekts steht, und nichts sonst." : "Jede Ressource steht danach im Inventar des Projekts und lässt sich von dort wieder abbauen."}>
        <PlanList resources={run.plan.resources} />
      </Block>
      <Block title="Was es kostet">
        <Box>
          <ul className="flex list-disc flex-col gap-1.5 pl-4 text-sm text-muted-foreground">
            {run.plan.costs.map((cost) => (
              <li key={cost}>{cost}</li>
            ))}
          </ul>
        </Box>
      </Block>
      {run.plan.problems.map((problem) => (
        <Notice key={problem.text} tone={problem.blocks ? "error" : "info"}>
          {problem.text}
        </Notice>
      ))}
    </>
  );
}

/** The one approval of a run, of exactly the plan above; or dropping it. */
function Decide({ run }: { run: FactoryRun }) {
  const blocked = blockers(run.plan).length > 0;
  const teardown = run.kind === "teardown";
  return (
    <Box className="flex flex-wrap items-center justify-between gap-3">
      <p className="max-w-xl text-sm text-muted-foreground">
        {blocked
          ? "Noch nicht freigebbar: Löse zuerst, was oben rot steht, und lege den Plan dann neu an."
          : teardown
            ? "Deine Freigabe gilt genau diesem Plan. Danach läuft der Abbau Schritt für Schritt."
            : "Deine Freigabe gilt genau diesem Plan. Danach läuft alles ohne weiteren Klick, bis die Dev-Adresse steht."}
      </p>
      <div className="flex flex-wrap gap-2">
        <ActionForm action={cancelRun} values={{ runId: run.id }}>
          <Submit variant="outline">Verwerfen</Submit>
        </ActionForm>
        <ActionForm action={approveRun} values={{ runId: run.id, hash: run.hash }}>
          <Submit disabled={blocked} variant={teardown ? "destructive" : "primary"} confirm={teardown ? "Wirklich abbauen?" : "Jetzt anlegen?"}>
            {teardown ? "Freigeben und abbauen" : "Freigeben und anlegen"}
          </Submit>
        </ActionForm>
      </div>
    </Box>
  );
}

function Head({ run }: { run: FactoryRun }) {
  return (
    <Box className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <StatusMark status={run.status} />
        <time dateTime={new Date(run.updatedAt * 1000).toISOString()} title={when(run.updatedAt)} className="text-xs text-muted-foreground">
          Stand {ago(run.updatedAt)}
        </time>
      </div>
      {run.spec.wish ? <p className="text-sm">{run.spec.wish}</p> : null}
      {run.note && run.status !== "failed" && run.status !== "waiting" ? <p className="text-sm text-muted-foreground">{run.note}</p> : null}
      <p className="text-xs text-muted-foreground">
        Geplant von {run.createdBy ?? "unbekannt"}
        {run.approvedBy ? ` · freigegeben von ${run.approvedBy}` : ""}
      </p>
    </Box>
  );
}

/**
 * /settings/projects/new/[run]: one run of the project factory (structure plan S7, ADR 0072). Before the approval
 * it is a plan; after it, the steps and the inventory. A run that stopped says why and continues from there.
 */
export function RunPage({ data }: { data: FactoryRunData }) {
  const { run, canManage } = data;
  return (
    <Page
      title={run ? runTitle(run) : "Lauf der Projektfabrik"}
      intro={run?.kind === "teardown" ? "Der Abbau entfernt, was die Fabrik für dieses Projekt angelegt hat. Ein Repository wird archiviert, nie gelöscht." : "Aus deinen Antworten wird ein Plan. Du gibst ihn einmal frei; dann entstehen Repository, Projekt und Dev-Umgebung."}
      actions={
        <>
          {run?.projectId && run.status !== "planned" && run.status !== "cancelled" ? (
            <Button asChild variant="outline" size="sm">
              <Link href={projectFile(run.projectId)}>Zur Projektakte</Link>
            </Button>
          ) : null}
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/projects/new">Alle Läufe</Link>
          </Button>
        </>
      }
    >
      {data.error ? <Notice tone="error">{data.error}</Notice> : null}
      {run ? (
        <>
          <Head run={run} />
          {run.status === "planned" || run.status === "cancelled" ? <Plan run={run} /> : null}
          {run.status === "planned" && canManage ? <Decide run={run} /> : null}
          {run.status !== "cancelled" ? (
            <Block
              title="Schritte"
              aside={
                canManage && (run.status === "failed" || run.status === "waiting") ? (
                  <ActionForm action={resumeRun} values={{ runId: run.id }}>
                    <Submit variant="outline">{run.status === "failed" ? "Fortsetzen" : "Jetzt nachsehen"}</Submit>
                  </ActionForm>
                ) : null
              }
            >
              <StepList run={run} />
              {isMoving(run.status) ? <RunWatch /> : null}
            </Block>
          ) : null}
          {run.resources.length && run.status !== "planned" ? (
            <Block title="Inventar" hint="Was dieser Lauf angelegt hat und was daraus wurde.">
              <ResourceList resources={run.resources} />
            </Block>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}
