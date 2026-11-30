import { cn } from "@ugur/core";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@ugur/ui";
import type { AgentSummary, OfficeDelivery, OfficeTask, ThreadProject } from "../../types";
import { byColumn, COLUMNS } from "./board";
import { TaskCard } from "./TaskCard";

interface TaskBoardProps {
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
}

const OPEN_DELIVERY = new Set(["running", "waiting_owner", "awaiting_acceptance"]);

/** The order that matters when reading top down: what is stuck, what moves, then what comes. */
const READING_ORDER = ["blocked", "qa", "review", "in_progress", "ready", "backlog", "done"] as const;
const LABEL = Object.fromEntries(COLUMNS.map(({ status, label }) => [status, label]));

/** The tickets by status. A column without tickets takes only the room of its name. */
export function TaskBoard({ tasks, projects, agents, company, layout, selectedId, onSelectTask, deliveries }: TaskBoardProps) {
  const columns = byColumn(tasks);
  const open = new Map(deliveries.filter((delivery) => OPEN_DELIVERY.has(delivery.status)).map((delivery) => [delivery.taskId, delivery]));
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const card = (task: OfficeTask, row: boolean) => (
    <li key={task.id}>
      <TaskCard
        task={task}
        row={row}
        projectName={company ? (task.projectId ? (names.get(task.projectId) ?? task.projectId) : "ohne Projekt") : null}
        agent={agents.find((agent) => agent.id === task.agent?.id) ?? null}
        selected={task.id === selectedId}
        delivery={open.get(task.id) ?? null}
        onSelect={() => onSelectTask(task)}
      />
    </li>
  );

  if (!tasks.length) {
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>Keine Aufgaben</EmptyTitle>
          <EmptyDescription>In diesem Bereich passt gerade keine Aufgabe zur Auswahl.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  if (layout === "list") {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
        {READING_ORDER.filter((status) => columns[status].length).map((status) => (
          <section key={status} aria-label={LABEL[status]} className="flex flex-col gap-2">
            <h3 className={cn("flex items-baseline justify-between font-sans text-sm font-medium", status === "blocked" && "text-destructive")}>
              {LABEL[status]}
              <span className="font-mono text-xs text-muted-foreground">{columns[status].length}</span>
            </h3>
            <ul className="flex flex-col gap-1.5">{columns[status].map((task) => card(task, true))}</ul>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 snap-x scroll-p-4 gap-3 overflow-x-auto p-4">
      {COLUMNS.map(({ status, label }) => {
        const count = columns[status].length;
        if (!count) {
          return (
            <section key={status} aria-label={`${label}, leer`} className="flex w-9 shrink-0 justify-center rounded-lg border border-dashed border-border py-3">
              <h3 className="font-sans text-xs text-muted-foreground [writing-mode:vertical-rl]">{label}</h3>
            </section>
          );
        }
        return (
          <section key={status} aria-label={label} className="flex min-h-0 w-[min(19rem,80vw)] shrink-0 snap-start flex-col gap-2 rounded-lg bg-muted p-2 xl:w-auto xl:min-w-48 xl:flex-1">
            <header className="flex items-baseline justify-between px-1 pt-0.5">
              <h3 className={cn("font-sans text-sm font-medium", status === "blocked" && "text-destructive")}>{label}</h3>
              <span className="font-mono text-xs text-muted-foreground">{count}</span>
            </header>
            <ul className="flex min-h-0 flex-col gap-2 overflow-y-auto p-0.5">{columns[status].map((task) => card(task, false))}</ul>
          </section>
        );
      })}
    </div>
  );
}
