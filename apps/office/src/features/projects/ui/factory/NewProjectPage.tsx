import Link from "next/link";
import { Button } from "@ugur/ui";
import { ago, when } from "@/src/lib/time";
import { Block, listBox, Notice, Nothing, Page, textLink } from "@/src/ui/parts";
import type { FactoryStart } from "../../factory-queries";
import { runTitle, type FactoryRun } from "../../factory-types";
import { NewProjectForm } from "./NewProjectForm";
import { StatusMark } from "./RunParts";

function RunLine({ run }: { run: FactoryRun }) {
  return (
    <li className="flex flex-col gap-0.5 px-4 py-3">
      <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <Link href={`/settings/projects/new/${run.id}`} className={`${textLink} min-w-0 truncate text-sm`}>
          {runTitle(run)}
        </Link>
        <span className="flex items-center gap-3">
          <StatusMark status={run.status} />
          <time dateTime={new Date(run.updatedAt * 1000).toISOString()} title={when(run.updatedAt)} className="text-xs text-muted-foreground">
            {ago(run.updatedAt)}
          </time>
        </span>
      </span>
      {run.note ? <span className="text-xs break-words text-muted-foreground">{run.note}</span> : null}
    </li>
  );
}

/**
 * /settings/projects/new: the project factory (structure plan S7, ADR 0072). A sentence and a few choices become a
 * plan; the plan's page asks for the one approval. Below, the latest runs with where each stands.
 */
export function NewProjectPage({ data }: { data: FactoryStart }) {
  const { options, runs } = data;
  // Who may decide is the session's to say: a read of the API carries no rights, so its own answer to that is "no".
  const mayDecide = data.canManage;
  return (
    <Page
      title="Neues Projekt"
      intro="Aus einem Satz entstehen ein Repository, das Projekt mit Ziel und Team und eine laufende Dev-Adresse. Vorher siehst du, was angelegt wird und was es kostet, und gibst genau das einmal frei."
      actions={
        <Button asChild variant="outline" size="sm">
          <Link href="/settings/projects">Alle Projekte</Link>
        </Button>
      }
    >
      {data.error ? <Notice tone="error">{data.error}</Notice> : null}
      {options ? (
        <Block title="Was soll entstehen?" hint="Ein vorhandenes Repository verbindest du stattdessen im Projekte-Fenster des Büros; die Fabrik legt nur Neues an.">
          {mayDecide ? <NewProjectForm options={options} /> : <Nothing>Nur der Owner plant und gibt einen Lauf der Projektfabrik frei.</Nothing>}
        </Block>
      ) : null}
      <Block title={`Läufe (${runs.length})`} hint="Jeder Plan und was aus ihm wurde. Ein angehaltener Lauf sagt, woran er hängt, und setzt dort fort.">
        {runs.length ? (
          <ul className={listBox}>
            {runs.map((run) => (
              <RunLine key={run.id} run={run} />
            ))}
          </ul>
        ) : (
          <Nothing>Noch kein Lauf.</Nothing>
        )}
      </Block>
    </Page>
  );
}
