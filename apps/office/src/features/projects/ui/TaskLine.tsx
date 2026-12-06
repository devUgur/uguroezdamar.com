import Link from "next/link";
import { ActionForm, InstantSelect } from "@/src/ui/ActionForm";
import { selectField } from "@/src/ui/parts";
import { moveTaskToSprint } from "../actions";
import type { ProjectTask, Sprint } from "../types";

const STATUS: Record<ProjectTask["status"], string> = { backlog: "Backlog", ready: "Bereit", in_progress: "In Arbeit", review: "Review", qa: "QA", blocked: "Blockiert", done: "Erledigt" };

interface TaskLineProps {
  task: ProjectTask;
  projectId: string;
  /** Sprints the task may move to. */
  sprints: Sprint[];
  canManage: boolean;
}

/** One task: where it stands and where it is planned; it opens in the office. */
export function TaskLine({ task, projectId, sprints, canManage }: TaskLineProps) {
  const value = task.sprintId ?? "";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm">
      <span className="w-20 shrink-0 text-xs text-muted-foreground">{STATUS[task.status]}</span>
      <Link href={`/?project=${projectId}&view=board&select=task:${task.id}`} prefetch={false} className="min-w-0 flex-1 basis-48 truncate underline-offset-4 hover:underline">
        {task.key ? <span className="mr-2 font-mono text-xs text-muted-foreground">{task.key}</span> : null}
        {task.title}
      </Link>
      <span className="text-xs text-muted-foreground">{[task.storyPoints ? `${task.storyPoints} SP` : null, task.agent?.name].filter(Boolean).join(" · ")}</span>
      {canManage && task.status !== "done" ? (
        <ActionForm action={moveTaskToSprint} values={{ taskId: task.id }} className="w-36">
          <InstantSelect key={value} name="sprintId" defaultValue={value} aria-label={`Sprint von ${task.title}`} className={`${selectField} h-8 px-2 text-xs`}>
            <option value="">Backlog</option>
            {sprints.map((sprint) => (
              <option key={sprint.id} value={sprint.id}>
                {sprint.name}
              </option>
            ))}
          </InstantSelect>
        </ActionForm>
      ) : null}
    </li>
  );
}
