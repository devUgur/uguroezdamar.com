import { cn } from "@ugur/core";
import { PlusIcon, SquareKanbanIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import type { OfficeTask, ThreadProject } from "../../types";
import { byColumn, COLUMNS } from "../board/board";
import { groupTitle, Panel, rowButton, rowList } from "./frame";
import type { Selection } from "./selection";

interface WorkViewProps {
  title: string;
  tasks: OfficeTask[];
  projects: ThreadProject[];
  company: boolean;
  onBoard: () => void;
  onSelect: (selection: Selection) => void;
  onBack: () => void;
}

/** The order that matters when reading top down: what is stuck, what moves, then what comes. */
const ORDER = ["blocked", "qa", "review", "in_progress", "ready", "backlog", "done"] as const;

/** The scope's work as a list; the board in the middle shows the same with columns. */
export function WorkView({ title, tasks, projects, company, onBoard, onSelect, onBack }: WorkViewProps) {
  const columns = byColumn(tasks);
  const names = new Map(projects.map((project) => [project.id, project.name]));
  return (
    <Panel
      title="Arbeit"
      kicker={title}
      onBack={onBack}
      actions={
        <Button type="button" variant="ghost" size="sm" onClick={onBoard}>
          <SquareKanbanIcon data-icon="inline-start" />
          Tafel
        </Button>
      }
    >
      <Button type="button" className="self-start" onClick={() => onSelect({ kind: "new-task" })}>
        <PlusIcon data-icon="inline-start" />
        Neue Aufgabe
      </Button>
      {tasks.length ? null : <p className="text-sm text-muted-foreground">Noch keine Aufgaben in diesem Bereich.</p>}
      {ORDER.filter((status) => columns[status].length).map((status) => (
        <section key={status} aria-label={COLUMNS.find((column) => column.status === status)?.label} className="flex flex-col gap-1.5">
          <h3 className={cn(groupTitle, "flex justify-between", status === "blocked" && "text-destructive")}>
            {COLUMNS.find((column) => column.status === status)?.label}
            <span className="font-mono">{columns[status].length}</span>
          </h3>
          <ul className={rowList}>
            {columns[status].map((task) => (
              <li key={task.id}>
                <button type="button" onClick={() => onSelect({ kind: "task", id: task.id })} className={rowButton}>
                  <span className="line-clamp-2 text-sm">{task.title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {[company && task.projectId ? (names.get(task.projectId) ?? task.projectId) : null, task.agent?.name ?? "nicht zugewiesen", task.storyPoints ? `${task.storyPoints} SP` : null].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Panel>
  );
}
