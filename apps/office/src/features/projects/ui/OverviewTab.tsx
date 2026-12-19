import Link from "next/link";
import { projectFile } from "@/src/lib/scope";
import { Block, Stat, textLink } from "@/src/ui/parts";
import type { ProjectDetail } from "../queries";
import type { Project } from "../types";
import { Addresses } from "./Addresses";
import { GoalProgress } from "./GoalProgress";
import { ProjectGoal } from "./ProjectGoal";
import { ProjectMode } from "./ProjectMode";
import { Standing } from "./Standing";

const ACTIVE = new Set(["in_progress", "review", "qa"]);

/**
 * Part Übersicht of the project's file (structure plan 3.5): what the project is, how it runs, how it stands and why,
 * what it is for, and where it runs. Everything else has a part of its own.
 */
export function OverviewTab({ project, data }: { project: Project; data: ProjectDetail }) {
  const open = data.tasks.filter((task) => task.status !== "done");
  const working = open.filter((task) => ACTIVE.has(task.status));
  const blocked = open.filter((task) => task.status === "blocked");
  const sprint = data.sprints.find((entry) => entry.status === "active");
  return (
    <>
      {project.summary ? (
        <p className="max-w-3xl text-sm">{project.summary}</p>
      ) : data.canManage ? (
        <p className="text-sm text-muted-foreground">
          Noch keine Kurzbeschreibung.{" "}
          <Link href={projectFile(project.id, "settings")} className={textLink}>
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
      <Block
        title="Lagebild"
        hint="Was läuft, worauf das Projekt wartet und was als Nächstes dran ist. Berechnet, ohne Modell."
        aside={
          <Link href={`/?project=${encodeURIComponent(project.id)}&view=board`} className={`${textLink} text-xs text-muted-foreground`}>
            Tafel
          </Link>
        }
      >
        <Standing standing={data.standing} projectId={project.id} />
      </Block>
      <Block id="ziel" title="Ziel" hint="PRODUCT.md im primären Repository: wozu das Projekt da ist und woran es sich messen lässt. Jede Planung richtet sich danach.">
        <ProjectGoal view={data.goal} projectId={project.id} hasRepo={Boolean(project.repo)} canManage={data.canManage} />
      </Block>
      {data.goal?.goal ? (
        <Block id="fortschritt" title="Fortschritt" hint="Erfüllte Abnahmekriterien je Meilenstein: Ein Kriterium ist erfüllt, wenn jedes Ticket, das darauf einzahlt, gemergt ist.">
          <GoalProgress progress={data.progress} />
        </Block>
      ) : null}
      <Block
        title="Adressen"
        hint="Produktion und Dev je App."
        aside={
          <Link href={projectFile(project.id, "apps")} className={`${textLink} text-xs text-muted-foreground`}>
            Apps und Umgebungen
          </Link>
        }
      >
        <Addresses data={data.environments} />
      </Block>
    </>
  );
}
