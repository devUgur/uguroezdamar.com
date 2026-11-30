import { cn } from "@ugur/core";
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@ugur/ui";
import type { AgentSummary, OfficeDelivery, OfficeTask, TaskStatus, ThreadProject } from "../../types";
import { COLUMNS } from "./board";
import { TaskCard } from "./TaskCard";

interface TaskBoardProps {
  /** In the order they are shown. */
  tasks: OfficeTask[];
  projects: ThreadProject[];
  agents: AgentSummary[];
  /** Company level: cards name their project. */
  company: boolean;
  /** Columns side by side, or one list by status. */
  layout: "columns" | "list";
  selectedId: string | null;
  onSelectTask: (task: OfficeTask) => void;
  /** Open workflows, shown on their task's card. */
  deliveries: OfficeDelivery[];
  /** Shows everything again; missing when nothing is left out. */
  onReset?: () => void;
}

const OPEN_DELIVERY = new Set(["running", "waiting_owner", "awaiting_acceptance"]);

/** The order that matters when reading top down: what is stuck, what moves, then what comes. */
const READING_ORDER: TaskStatus[] = ["blocked", "qa", "review", "in_progress", "ready", "backlog", "done"];
const MARK: Record<TaskStatus, string> = { backlog: "bg-border", ready: "bg-muted-foreground", in_progress: "bg-room-dev", review: "bg-room-server", qa: "bg-room-planning", blocked: "bg-destructive", done: "bg-room-qa" };
const LABEL = Object.fromEntries(COLUMNS.map(({ status, label }) => [status, label])) as Record<TaskStatus, string>;

/** The tickets by status. A status without tickets has no column; its name stands at the end. */
export function TaskBoard({ tasks, projects, agents, company, layout, selectedId, onSelectTask, deliveries, onReset }: TaskBoardProps) {
  const open = new Map(deliveries.filter((delivery) => OPEN_DELIVERY.has(delivery.status)).map((delivery) => [delivery.taskId, delivery]));
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const order = layout === "list" ? READING_ORDER : COLUMNS.map(({ status }) => status);
  const groups = order.map((status) => ({ status, own: tasks.filter((task) => task.status === status) }));
  const filled = groups.filter(({ own }) => own.length);
  const empty = groups.filter(({ own }) => !own.length).map(({ status }) => LABEL[status]);

  if (!tasks.length) {
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>Keine Aufgaben</EmptyTitle>
          <EmptyDescription>{onReset ? "Zur Auswahl passt gerade keine Aufgabe." : "In diesem Bereich gibt es noch keine Aufgaben."}</EmptyDescription>
        </EmptyHeader>
        {onReset ? (
          <EmptyContent>
            <Button type="button" variant="outline" size="sm" onClick={onReset}>
              Alles zeigen
            </Button>
          </EmptyContent>
        ) : null}
      </Empty>
    );
  }

  return (
    <div className={cn("min-h-0 flex-1 [scrollbar-width:thin]", layout === "list" ? "flex flex-col gap-5 overflow-y-auto px-4 pt-1 pb-4" : "flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-3")}>
      {filled.map(({ status, own }) => (
        <section key={status} aria-label={LABEL[status]} className={cn("flex flex-col gap-2", layout === "columns" && "min-h-0 w-[min(15rem,80vw)] shrink-0 snap-start @4xl:w-auto @4xl:min-w-44 @4xl:flex-1")}>
          <header className="flex items-center gap-2 pb-1">
            <span aria-hidden className={cn("size-2 rounded-full", MARK[status])} />
            <h3 className="font-sans text-sm font-medium tracking-normal">{LABEL[status]}</h3>
            <span className="font-mono text-xs text-muted-foreground">{own.length}</span>
          </header>
          <ul className={cn("flex flex-col gap-2", layout === "columns" ? "min-h-0 overflow-y-auto pb-1 [scrollbar-width:thin]" : "@3xl:grid @3xl:grid-cols-2")}>
            {own.map((task) => (
              <li key={task.id}>
                <TaskCard
                  task={task}
                  projectName={company ? (task.projectId ? (names.get(task.projectId) ?? task.projectId) : "ohne Projekt") : null}
                  agent={agents.find((agent) => agent.id === task.agent?.id) ?? null}
                  selected={task.id === selectedId}
                  delivery={open.get(task.id) ?? null}
                  onSelect={() => onSelectTask(task)}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {empty.length ? <p className={cn("text-xs text-muted-foreground", layout === "columns" && "w-24 shrink-0 pt-1")}>Leer: {empty.join(", ")}</p> : null}
    </div>
  );
}
