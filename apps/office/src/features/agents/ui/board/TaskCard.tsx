import { cn } from "@ugur/core";
import { CircleDashedIcon } from "lucide-react";
import { Badge } from "@ugur/ui";
import type { AgentSummary, OfficeDelivery, OfficeTask } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import { PRIORITY_LABEL } from "./filter";
import { DOING, runningStep } from "./progress";

const DELIVERY_LABEL: Record<string, string> = { running: "arbeitet", waiting_owner: "wartet auf dich", awaiting_acceptance: "zur Abnahme" };

interface TaskCardProps {
  task: OfficeTask;
  /** Named on the company level only. */
  projectName: string | null;
  agent: AgentSummary | null;
  selected: boolean;
  /** Its open way through the team, if there is one. */
  delivery: OfficeDelivery | null;
  /** One line instead of a card. */
  row?: boolean;
  onSelect: () => void;
}

function Marks({ task, delivery }: Pick<TaskCardProps, "task" | "delivery">) {
  const running = runningStep(delivery);
  return (
    <>
      {delivery ? <Badge variant={delivery.status === "running" ? "secondary" : "destructive"}>{running?.progress ? DOING[running.progress.phase] : (DELIVERY_LABEL[delivery.status] ?? delivery.step)}</Badge> : null}
      {task.priority === "urgent" || task.priority === "high" ? <Badge variant="outline" className="border-destructive text-destructive">{PRIORITY_LABEL[task.priority]}</Badge> : null}
      {task.priority === "low" ? <Badge variant="outline">{PRIORITY_LABEL.low}</Badge> : null}
    </>
  );
}

function Owner({ task, agent }: Pick<TaskCardProps, "task" | "agent">) {
  if (agent) return <AgentAvatar agent={agent} size="sm" />;
  return <CircleDashedIcon aria-hidden className={cn("size-5 shrink-0 text-muted-foreground", task.agent && "hidden")} />;
}

/** A ticket on the board, as a card or as a row of the list. */
export function TaskCard({ task, projectName, agent, selected, delivery, row = false, onSelect }: TaskCardProps) {
  const owner = task.agent?.name ?? "nicht zugewiesen";
  const points = task.storyPoints ? `${task.storyPoints} SP` : null;
  const frame = cn("w-full rounded-lg border bg-background text-left transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", selected ? "border-ring ring-2 ring-ring" : "border-border");
  if (row) {
    return (
      <button type="button" onClick={onSelect} aria-pressed={selected} className={cn(frame, "flex items-center gap-3 px-3 py-2")}>
        <Owner task={task} agent={agent} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm sm:truncate">{task.title}</span>
          <span className="block truncate text-xs text-muted-foreground">{[projectName, owner, points].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row">
          <Marks task={task} delivery={delivery} />
        </span>
      </button>
    );
  }
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected} className={cn(frame, "flex flex-col gap-2.5 p-3")}>
      {projectName ? <span className="max-w-full truncate text-xs text-muted-foreground">{projectName}</span> : null}
      <span className="line-clamp-3 text-sm leading-snug">{task.title}</span>
      <span className="flex flex-wrap gap-1 empty:hidden">
        <Marks task={task} delivery={delivery} />
      </span>
      <span className="flex w-full items-center gap-2 text-xs text-muted-foreground">
        <Owner task={task} agent={agent} />
        <span className="min-w-0 flex-1 truncate">{owner}</span>
        {points ? <span className="font-mono">{points}</span> : null}
      </span>
    </button>
  );
}
