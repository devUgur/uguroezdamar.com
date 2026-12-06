import { cn } from "@ugur/core";
import { CircleDashedIcon, SignalHighIcon, SignalLowIcon, type LucideIcon } from "lucide-react";
import type { AgentSummary, OfficeDelivery, OfficeTask } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import { ProjectName } from "../projects/marks";
import { PRIORITY_LABEL } from "./filter";
import { DOING, runningStep } from "./progress";

const DELIVERY_LABEL: Record<string, string> = { running: "arbeitet", waiting_owner: "wartet auf dich", awaiting_acceptance: "wartet auf deinen Merge" };
const PRIORITY_ICON: Partial<Record<OfficeTask["priority"], LucideIcon>> = { urgent: SignalHighIcon, high: SignalHighIcon, low: SignalLowIcon };

interface TaskCardProps {
  task: OfficeTask;
  /** The company level names the project of each ticket. */
  company: boolean;
  agent: AgentSummary | null;
  selected: boolean;
  /** Its open way through the team, if there is one. */
  delivery: OfficeDelivery | null;
  onSelect: () => void;
}

/** Where the ticket stands with the team, as a dot and a word. */
function Standing({ delivery }: { delivery: OfficeDelivery }) {
  const running = delivery.status === "running";
  const step = runningStep(delivery);
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 text-xs", running ? "text-muted-foreground" : "text-destructive")}>
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", running ? "bg-room-dev motion-safe:animate-pulse" : "bg-destructive")} />
      <span className="truncate">{step?.progress ? DOING[step.progress.phase] : (DELIVERY_LABEL[delivery.status] ?? delivery.step)}</span>
    </span>
  );
}

function Priority({ priority }: { priority: OfficeTask["priority"] }) {
  const Icon = PRIORITY_ICON[priority];
  if (!Icon) return null;
  return <Icon aria-label={`Priorität ${PRIORITY_LABEL[priority]}`} className={cn("size-4 shrink-0", priority === "low" ? "text-muted-foreground" : "text-destructive")} />;
}

/** A ticket on the board: its title, and one quiet line about who and how it stands. */
export function TaskCard({ task, company, agent, selected, delivery, onSelect }: TaskCardProps) {
  const owner = task.agent?.name ?? "nicht zugewiesen";
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn("flex w-full flex-col gap-2 rounded-lg border bg-card/75 p-3 text-left shadow-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", selected ? "border-ring bg-accent" : "border-border/60")}
    >
      {company || task.key ? (
        <span className="flex w-full min-w-0 items-center gap-2 text-xs text-muted-foreground">
          {task.key ? <span className="shrink-0 font-mono">{task.key}</span> : null}
          {company ? <ProjectName id={task.projectId} className="min-w-0" /> : null}
        </span>
      ) : null}
      <span className="line-clamp-3 text-sm leading-snug">{task.title}</span>
      <span className="flex w-full items-center gap-2 text-xs text-muted-foreground">
        {agent ? <AgentAvatar agent={agent} size="sm" /> : <CircleDashedIcon aria-hidden className="size-5 shrink-0" />}
        <span className="sr-only">{owner}</span>
        {delivery ? <Standing delivery={delivery} /> : <span className="min-w-0 truncate">{owner}</span>}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          <Priority priority={task.priority} />
          {task.storyPoints ? <span className="font-mono">{task.storyPoints}</span> : null}
        </span>
      </span>
    </button>
  );
}
