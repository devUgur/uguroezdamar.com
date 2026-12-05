import { cn } from "@ugur/core";
import { Card } from "@ugur/ui";
import { removeMachine } from "../actions";
import { ago, memory, nodeIdOf, requirements } from "../setup";
import type { Seat, Stage } from "../types";
import { CoderList } from "./CoderList";
import { CopyBlock } from "./CopyBlock";

interface MachineCardProps {
  seat: Seat;
  stage: Stage;
  projectName: (id: string | null) => string;
  canManage: boolean;
}

function StatusDot({ online }: { online: boolean }) {
  return <span aria-hidden="true" className={cn("inline-block h-2 w-2 rounded-full", online ? "bg-primary" : "bg-muted-foreground/40")} />;
}

/** One workplace: the machine, its developer, what it works on, what it still needs, and what it did last. */
export function MachineCard({ seat, stage, projectName, canManage }: MachineCardProps) {
  const online = seat.status === "online";
  const isNode = seat.kind === "node";
  const open = isNode ? requirements(seat, stage).filter((requirement) => !requirement.met) : [];
  const device = [seat.device?.platform, seat.device?.logicalCpus ? `${seat.device.logicalCpus} cores` : null, memory(seat.device?.memoryBytes)].filter(Boolean).join(" · ");

  return (
    <Card className="flex min-w-0 flex-col gap-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h3 className="flex items-center gap-2 font-serif text-lg">
            <StatusDot online={online} />
            {seat.name}
          </h3>
          <p className="text-xs text-muted-foreground">
            {seat.occupant.name}
            {isNode ? ` · ${online ? "online" : `offline, last seen ${ago(seat.lastSeenAt)}`}` : " · always available"}
            {device ? ` · ${device}` : ""}
            {isNode ? ` · ${seat.projectId ? projectName(seat.projectId) : "all projects"}` : ""}
          </p>
        </div>
        {isNode && canManage ? (
          <form action={removeMachine}>
            <input type="hidden" name="nodeId" value={nodeIdOf(seat)} />
            <button type="submit" className="rounded-md border border-border px-3 py-1.5 text-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Remove
            </button>
          </form>
        ) : null}
      </header>

      <section aria-label="Current work" className="text-sm">
        {seat.jobs.length ? (
          <ul className="flex flex-col gap-1">
            {seat.jobs.map((job) => (
              <li key={job.threadId}>
                <span className="font-medium">{job.title}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {projectName(job.projectId)}
                  {job.phase ? ` · ${job.phase}` : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{online ? "Free. It takes the next ticket." : "Not working."}</p>
        )}
      </section>

      {open.length ? (
        <section aria-label="Still needed" className="flex flex-col gap-3 border-t border-border pt-3">
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Before it takes tickets</h4>
          {open.map((requirement) => (
            <div key={requirement.label} className="flex min-w-0 flex-col gap-1.5">
              <p className="text-sm">
                <span className="font-medium">{requirement.label}:</span> <span className="text-muted-foreground">{requirement.hint}</span>
              </p>
              {requirement.command ? <CopyBlock command={requirement.command} label={requirement.label} /> : null}
            </div>
          ))}
        </section>
      ) : null}

      {isNode && canManage ? <CoderList seat={seat} stage={stage} /> : null}

      {seat.recent.length ? (
        <section aria-label="Last runs" className="border-t border-border pt-3">
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {seat.recent.map((run) => (
              <li key={run.runId} className="flex min-w-0 justify-between gap-3">
                <span className="min-w-0 truncate">{run.title ?? "Ticket"} · {projectName(run.projectId)}</span>
                <span className={cn("shrink-0", run.status === "failed" ? "text-destructive" : "")}>
                  {run.status} · {ago(run.startedAt / 1000)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Card>
  );
}
