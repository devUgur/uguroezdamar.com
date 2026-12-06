import { Badge } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { listBox, Meter } from "@/src/ui/parts";
import { changeSprintStatus } from "../actions";
import type { ProjectTask, Sprint } from "../types";
import { TaskLine } from "./TaskLine";

interface SprintBoxProps {
  sprint: Sprint;
  tasks: ProjectTask[];
  projectId: string;
  open: Sprint[];
  canManage: boolean;
}

const STATUS: Record<Sprint["status"], string> = { planned: "geplant", active: "läuft", done: "abgeschlossen" };
const date = (value: number | null) => (value ? new Date(value * 1000).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" }) : "offen");

/** A sprint with its goal, its progress and its tasks, and the step that comes next. */
export function SprintBox({ sprint, tasks, projectId, open, canManage }: SprintBoxProps) {
  const next = sprint.status === "planned" ? { status: "active", label: "Starten" } : sprint.status === "active" ? { status: "done", label: "Abschließen" } : null;
  return (
    <section aria-label={`Sprint ${sprint.name}`} className="flex flex-col gap-3 rounded-lg border border-border/60 bg-card/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-sans text-sm font-medium tracking-normal">
            {sprint.name}
            <Badge variant="outline">{STATUS[sprint.status]}</Badge>
          </h3>
          <p className="text-xs text-muted-foreground">
            {date(sprint.startsAt)} bis {date(sprint.endsAt)} · {sprint.tasksDone} von {sprint.tasksTotal} erledigt{sprint.pointsTotal ? ` · ${sprint.pointsTotal} SP` : ""}
          </p>
        </div>
        {next && canManage ? (
          <ActionForm action={changeSprintStatus} values={{ projectId, sprintId: sprint.id, status: next.status }}>
            <Submit variant="outline" confirm={next.status === "done" ? "Wirklich abschließen?" : undefined}>
              {next.label}
            </Submit>
          </ActionForm>
        ) : null}
      </div>
      {sprint.goal ? <p className="text-sm">{sprint.goal}</p> : null}
      {sprint.tasksTotal ? <Meter label="Fortschritt" share={sprint.tasksDone / sprint.tasksTotal} /> : null}
      {tasks.length ? (
        <ul className={listBox}>
          {tasks.map((task) => (
            <TaskLine key={task.id} task={task} projectId={projectId} sprints={open} canManage={canManage} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
