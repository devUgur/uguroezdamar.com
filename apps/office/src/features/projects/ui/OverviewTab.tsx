import Link from "next/link";
import { Badge } from "@ugur/ui";
import { Block, Nothing, Stat, textLink } from "@/src/ui/parts";
import type { ProjectDetail } from "../queries";
import { ROLE_LABELS, type Project } from "../types";
import { Environments } from "./Environments";
import { ProjectGoal } from "./ProjectGoal";
import { ProjectMode } from "./ProjectMode";

const ACTIVE = new Set(["in_progress", "review", "qa"]);

/** Tab Übersicht: what the project is, how much is going on, its goal, repositories and environments at a glance. */
export function OverviewTab({ project, data }: { project: Project; data: ProjectDetail }) {
  const open = data.tasks.filter((task) => task.status !== "done");
  const working = open.filter((task) => ACTIVE.has(task.status));
  const blocked = open.filter((task) => task.status === "blocked");
  const sprint = data.sprints.find((entry) => entry.status === "active");
  const tab = (name: string) => `/settings/projects/${project.id}?tab=${name}`;
  return (
    <>
      {project.summary ? (
        <p className="max-w-3xl text-sm">{project.summary}</p>
      ) : data.canManage ? (
        <p className="text-sm text-muted-foreground">
          Noch keine Kurzbeschreibung.{" "}
          <Link href={tab("settings")} className={textLink}>
            In den Einstellungen ergänzen
          </Link>
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
        <Stat label="Offene Tickets" value={open.length} hint={blocked.length ? `${blocked.length} blockiert` : undefined} alert={blocked.length > 0} />
        <Stat label="In Arbeit" value={working.length} hint="in Arbeit, Prüfung oder QA" />
        <Stat label="Sprint" value={sprint ? `${sprint.tasksDone}/${sprint.tasksTotal}` : "–"} hint={sprint ? sprint.name : "kein aktiver Sprint"} />
        <Stat label="Repositories" value={project.repositories.length} hint={project.repositories.length > 1 ? "eins primär" : undefined} />
      </div>
      <Block title="Betriebsart" hint="Die eine Wahl, wie dieses Projekt läuft: was das Team von selbst tut und was auf dich wartet.">
        <ProjectMode run={data.run} projectId={project.id} canManage={data.canManage} />
      </Block>
      <Block title="Ziel" hint="PRODUCT.md im primären Repository: wozu das Projekt da ist und woran es sich messen lässt. Jede Planung richtet sich danach.">
        <ProjectGoal view={data.goal} projectId={project.id} hasRepo={Boolean(project.repo)} canManage={data.canManage} />
      </Block>
      <Block
        title="Repositories"
        aside={
          <Link href={tab("repositories")} className={`${textLink} text-xs text-muted-foreground`}>
            Verwalten
          </Link>
        }
      >
        {project.repositories.length ? (
          <ul className="flex flex-wrap gap-2">
            {project.repositories.map((repository) => (
              <li key={repository.id} className="flex items-center gap-2 rounded-md border border-border/60 bg-card/60 px-3 py-1.5 text-sm">
                <span className="font-mono">{repository.repo}</span>
                {repository.role ? <Badge variant="outline">{ROLE_LABELS[repository.role]}</Badge> : null}
                {repository.primary ? <Badge>primär</Badge> : null}
              </li>
            ))}
          </ul>
        ) : (
          <Nothing>Noch kein Repository.</Nothing>
        )}
      </Block>
      <Block
        id="umgebungen"
        title="Umgebungen"
        hint="Je App Produktion, Dev und die Vorschauen offener Pull Requests, mit dem laufenden Stand und den Tickets, die er brachte. Ausgeliefert wird in der CI des Repositories. Produktion und Dev bleiben; eine Vorschau lebt, solange ihr Pull Request offen ist."
      >
        <Environments data={data.environments} previews={data.previews} />
      </Block>
    </>
  );
}
