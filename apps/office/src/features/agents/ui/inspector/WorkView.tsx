import { cn } from "@ugur/core";
import { Button } from "@ugur/ui";
import type { OfficeTask, ThreadProject } from "../../types";
import { byColumn, COLUMNS } from "../board/board";
import { Panel, quietButton } from "./frame";
import type { MainView, Selection } from "./selection";

interface WorkViewProps {
  title: string;
  tasks: OfficeTask[];
  projects: ThreadProject[];
  company: boolean;
  view: MainView;
  onView: (view: MainView) => void;
  onSelect: (selection: Selection) => void;
  onBack: () => void;
}

/** The order that matters when reading top down: what is stuck, what moves, then what comes. */
const ORDER = ["blocked", "qa", "review", "in_progress", "ready", "backlog", "done"] as const;

/** The scope's work as a list; the board in the middle shows the same with columns. */
export function WorkView({ title, tasks, projects, company, view, onView, onSelect, onBack }: WorkViewProps) {
  const columns = byColumn(tasks);
  const names = new Map(projects.map((project) => [project.id, project.name]));
  return (
    <Panel
      title="Arbeit"
      kicker={title}
      onBack={onBack}
      actions={
        <button type="button" onClick={() => onView(view === "board" ? "world" : "board")} className={quietButton}>
          {view === "board" ? "Büro zeigen" : "Tafel zeigen"}
        </button>
      }
    >
      <Button type="button" variant="secondary" className="self-start" onClick={() => onSelect({ kind: "new-task" })}>
        Neue Aufgabe
      </Button>
      {tasks.length ? null : <p className="text-sm text-muted-foreground">Noch keine Aufgaben in diesem Bereich.</p>}
      {ORDER.filter((status) => columns[status].length).map((status) => (
        <section key={status} aria-label={COLUMNS.find((column) => column.status === status)?.label} className="flex flex-col gap-1">
          <h3 className={cn("flex justify-between text-xs uppercase tracking-wide text-muted-foreground", status === "blocked" && "text-destructive")}>
            {COLUMNS.find((column) => column.status === status)?.label}
            <span className="font-mono">{columns[status].length}</span>
          </h3>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
            {columns[status].map((task) => (
              <li key={task.id}>
                <button type="button" onClick={() => onSelect({ kind: "task", id: task.id })} className="flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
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
