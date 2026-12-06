import { Block, listBox, Nothing } from "@/src/ui/parts";
import type { ProjectDetail } from "../queries";
import type { Project } from "../types";
import { NewSprint } from "./NewSprint";
import { SprintBox } from "./SprintBox";
import { TaskLine } from "./TaskLine";

/** Part Arbeit of the project's file: open sprints, the backlog and what is done. New tickets come from the board. */
export function PlanningTab({ project, data }: { project: Project; data: ProjectDetail }) {
  const { sprints, tasks, canManage } = data;
  const open = sprints.filter((sprint) => sprint.status !== "done");
  const done = sprints.filter((sprint) => sprint.status === "done");
  const backlog = tasks.filter((task) => !task.sprintId && task.status !== "done");
  const of = (sprintId: string) => tasks.filter((task) => task.sprintId === sprintId);
  return (
    <>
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
  );
}
