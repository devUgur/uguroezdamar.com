import { cn } from "@ugur/core";
import { Dot, listBox, Meter, Nothing } from "@/src/ui/parts";
import type { GoalMilestone, GoalProgress as Progress } from "../types";

function criterionNote(criterion: GoalMilestone["criteria"][number]): string {
  if (criterion.met) return "erfüllt";
  if (!criterion.tickets) return "kein Ticket";
  return `${criterion.done} von ${criterion.tickets} Tickets gemergt`;
}

function MilestoneRow({ milestone, current }: { milestone: GoalMilestone; current: boolean }) {
  const total = milestone.criteria.length;
  return (
    <li className={cn("flex flex-col gap-2 px-4 py-3", current && "bg-accent/40")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm">
          <span className="font-mono text-xs text-muted-foreground">{milestone.id}</span> <span className="font-medium">{milestone.title}</span>
          {current ? <span className="text-xs text-muted-foreground"> · jetzt dran</span> : null}
        </p>
        <p className="text-xs text-muted-foreground">
          {milestone.met} von {total} Kriterien
        </p>
      </div>
      <Meter label={`${milestone.id}: ${milestone.met} von ${total} Kriterien erfüllt`} share={total ? milestone.met / total : 0} />
      <details open={current}>
        <summary className="cursor-pointer text-xs text-muted-foreground">Kriterien</summary>
        <ul className="mt-2 flex flex-col gap-1.5">
          {milestone.criteria.map((criterion) => (
            <li key={criterion.id} className="flex items-start gap-2 text-xs">
              <span className="mt-1">
                <Dot tone={criterion.met ? "good" : "quiet"} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-mono text-muted-foreground">{criterion.id}</span> {criterion.text}
              </span>
              <span className="shrink-0 text-muted-foreground">{criterionNote(criterion)}</span>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

/** Criteria met per milestone of the approved goal (PL7): met once every ticket that serves a criterion is merged. */
export function GoalProgress({ progress }: { progress: Progress | null }) {
  if (!progress) return <Nothing>Ohne freigegebenes Ziel gibt es nichts zu zählen.</Nothing>;
  if (!progress.milestones.length) return <Nothing>Die PRODUCT.md nennt keine Meilensteine mit Abnahmekriterien.</Nothing>;
  return (
    <div className="flex flex-col gap-2">
      <ul className={listBox}>
        {progress.milestones.map((milestone) => (
          <MilestoneRow key={milestone.id} milestone={milestone} current={milestone.id === progress.current} />
        ))}
      </ul>
      {progress.unassigned ? (
        <p className="text-xs text-muted-foreground">
          {progress.unassigned} {progress.unassigned === 1 ? "Ticket nennt" : "Tickets nennen"} kein Kriterium; sie zählen nicht mit.
        </p>
      ) : null}
    </div>
  );
}
