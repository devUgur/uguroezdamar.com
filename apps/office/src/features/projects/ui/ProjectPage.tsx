import Link from "next/link";
import { ArrowLeftIcon, GitCommitHorizontalIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Block, listBox, Nothing, Notice, Page } from "@/src/ui/parts";
import { startProjectChat } from "../actions";
import type { ProjectDetail } from "../queries";
import { Knowledge } from "./Knowledge";
import { ModelPolicy } from "./ModelPolicy";
import { NewSprint } from "./NewSprint";
import { Placement } from "./Placement";
import { ProjectGoal } from "./ProjectGoal";
import { ProjectKey } from "./ProjectKey";
import { ProjectProfile } from "./ProjectProfile";
import { SprintBox } from "./SprintBox";
import { TaskLine } from "./TaskLine";

/** /settings/projects/[id]: one project with its data policy, planning, knowledge and previews. */
export function ProjectPage({ data }: { data: ProjectDetail }) {
  const { project, sprints, tasks, previews, canManage, error } = data;
  const open = sprints.filter((sprint) => sprint.status !== "done");
  const done = sprints.filter((sprint) => sprint.status === "done");
  const backlog = tasks.filter((task) => !task.sprintId && task.status !== "done");
  const of = (sprintId: string) => tasks.filter((task) => task.sprintId === sprintId);
  return (
    <Page
      title={project ? (project.key ? `${project.name} · ${project.key}` : project.name) : "Projekt"}
      intro={project ? `${project.repo ?? "ohne Repository"} · ${project.visibility === "private" ? "privat" : "öffentlich"} · Ziel ${project.defaultBranch}` : undefined}
      actions={
        <>
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/projects">
              <ArrowLeftIcon />
              Alle Projekte
            </Link>
          </Button>
          {project ? (
            <>
              <Button asChild variant="outline" size="sm">
                <Link href={`/?project=${project.id}&view=board`}>Tafel</Link>
              </Button>
              {project.repo ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/settings/projects/${project.id}/history`}>
                    <GitCommitHorizontalIcon />
                    Verlauf
                  </Link>
                </Button>
              ) : null}
              <Button asChild variant="outline" size="sm">
                <Link href={`/settings/projects/${project.id}/graph`}>Wissensgraph</Link>
              </Button>
              {canManage ? (
                <ActionForm action={startProjectChat} values={{ projectId: project.id }}>
                  <Submit>Chat starten</Submit>
                </ActionForm>
              ) : null}
            </>
          ) : null}
        </>
      }
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {project ? (
        <>
          <Block title="Datenrichtlinie für Modelle" hint="Welche Anbieter Code und Gespräche dieses Projekts sehen dürfen.">
            <ModelPolicy project={project} canManage={canManage} />
          </Block>
          <Block title="Ziel" hint="PRODUCT.md im Repository: wozu das Projekt da ist und woran es sich messen lässt. Jede Planung richtet sich danach.">
            <ProjectGoal view={data.goal} projectId={project.id} hasRepo={Boolean(project.repo)} canManage={canManage} />
          </Block>
          <Block title="Kürzel" hint="Der Name, unter dem die Tickets dieses Projekts erscheinen: auf der Tafel, in GitHub-Issues und künftig in Branches und Commits.">
            <ProjectKey project={project} canManage={canManage} />
          </Block>
          <Block title="Projektprofil" hint="Typ, Phase und Versionierung: danach fragt der Eingang, plant der Planer und prüft die QA.">
            <ProjectProfile project={project} canManage={canManage} />
          </Block>
          <Block title="Umsetzung" hint="Wo die Tickets dieses Projekts gebaut werden und mit welchem Coding-CLI auf deinen Rechnern.">
            <Placement project={project} canManage={canManage} />
          </Block>
          <Block title={`Offene Sprints (${open.length})`}>
            {open.length ? (
              <div className="flex flex-col gap-3">
                {open.map((sprint) => (
                  <SprintBox key={sprint.id} sprint={sprint} tasks={of(sprint.id)} projectId={project.id} open={open} canManage={canManage} />
                ))}
              </div>
            ) : (
              <Nothing>Noch kein offener Sprint.</Nothing>
            )}
            {canManage ? <NewSprint projectId={project.id} /> : null}
          </Block>
          <Block title={`Backlog (${backlog.length})`} hint="Aufgaben ohne Sprint. Neue Aufgaben legst du auf der Tafel an.">
            {backlog.length ? (
              <ul className={listBox}>
                {backlog.map((task) => (
                  <TaskLine key={task.id} task={task} projectId={project.id} sprints={open} canManage={canManage} />
                ))}
              </ul>
            ) : (
              <Nothing>Nichts ohne Sprint.</Nothing>
            )}
          </Block>
          <Block title="Wissen & Gedächtnis" hint="Was die Agenten über dieses Projekt wissen: Dokumentation, Entscheidungen, erledigte Aufgaben.">
            <Knowledge projectId={project.id} data={data} />
          </Block>
          <Block title="Previews">
            {previews.previews.length ? (
              <ul className={listBox}>
                {previews.previews.map((preview) => (
                  <li key={preview.alias} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 text-sm">
                    <span>{preview.ref}</span>
                    {preview.status === "ready" ? (
                      <a href={preview.url} target="_blank" rel="noreferrer" className="font-mono text-xs break-all underline-offset-4 hover:underline">
                        {preview.url}
                      </a>
                    ) : (
                      <span className="text-xs text-destructive">Upload fehlgeschlagen</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <Nothing>{previews.available ? "Noch keine Preview. DevOps schlägt sie vor, du gibst sie frei." : "Previews sind noch nicht eingerichtet (ADR 0036)."}</Nothing>
            )}
          </Block>
          {done.length ? (
            <details className="rounded-lg border border-border/60 bg-card/60">
              <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Abgeschlossene Sprints ({done.length})</summary>
              <div className="flex flex-col gap-3 border-t border-border/60 p-4">
                {done.map((sprint) => (
                  <SprintBox key={sprint.id} sprint={sprint} tasks={of(sprint.id)} projectId={project.id} open={open} canManage={canManage} />
                ))}
              </div>
            </details>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}
