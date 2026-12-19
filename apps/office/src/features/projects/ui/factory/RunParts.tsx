import { CheckIcon, CircleIcon, ClockIcon, LoaderIcon, XIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Dot, listBox } from "@/src/ui/parts";
import { kindLabel, type PlanResource, providerLabel, RESOURCE_STATE, RUN_STATUS, safeUrl, type FactoryResource, type FactoryRun, type RunStatus, type StepState } from "../../factory-types";

/** Where a run stands, in a dot and a few words; red only when it stopped. */
export function StatusMark({ status }: { status: RunStatus }) {
  const { label, tone } = RUN_STATUS[status];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs">
      <Dot tone={tone} />
      <span className={cn(status === "failed" ? "font-medium text-destructive" : "text-muted-foreground")}>{label}</span>
    </span>
  );
}

const STEP: Record<StepState, { icon: typeof CheckIcon; label: string; className: string }> = {
  done: { icon: CheckIcon, label: "erledigt", className: "text-foreground" },
  running: { icon: LoaderIcon, label: "läuft", className: "text-foreground" },
  waiting: { icon: ClockIcon, label: "wartet", className: "text-muted-foreground" },
  failed: { icon: XIcon, label: "angehalten", className: "text-destructive" },
  pending: { icon: CircleIcon, label: "offen", className: "text-muted-foreground/60" },
};

/** The steps of a run in their order; the one it stopped or waits at carries the run's note. */
export function StepList({ run }: { run: Pick<FactoryRun, "steps" | "note" | "status"> }) {
  return (
    <ol className={listBox} aria-label="Schritte">
      {run.steps.map((step) => {
        const { icon: Icon, label, className } = STEP[step.state];
        const here = step.state === "failed" || step.state === "waiting";
        return (
          <li key={step.id} className="flex items-start gap-3 px-4 py-3">
            <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", className)} />
            <span className="min-w-0 flex-1">
              <span className={cn("block text-sm", step.state === "pending" && "text-muted-foreground")}>{step.label}</span>
              {here && run.note ? <span className={cn("block text-xs break-words", step.state === "failed" ? "text-destructive" : "text-muted-foreground")}>{run.note}</span> : null}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** What a plan would create or take down, before anything happens. */
export function PlanList({ resources }: { resources: PlanResource[] }) {
  return (
    <ul className={listBox} aria-label="Ressourcen des Plans">
      {resources.map((resource) => (
        <li key={`${resource.kind}:${resource.name}`} className="flex flex-col gap-0.5 px-4 py-3">
          <span className="flex flex-wrap items-baseline justify-between gap-x-4">
            <span className="min-w-0 text-sm break-words">
              {kindLabel(resource.kind)} <span className="font-mono text-xs">{resource.name}</span>
            </span>
            <span className="text-xs text-muted-foreground">{providerLabel(resource.provider)}</span>
          </span>
          <span className="text-xs text-muted-foreground">{resource.action ?? resource.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** The inventory: everything a run made, with what became of it. What stayed says why. */
export function ResourceList({ resources }: { resources: FactoryResource[] }) {
  return (
    <ul className={listBox} aria-label="Inventar">
      {resources.map((resource) => {
        const { label, tone } = RESOURCE_STATE[resource.state];
        const url = safeUrl(resource.url);
        return (
          <li key={resource.id} className="flex flex-col gap-0.5 px-4 py-3">
            <span className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span className="min-w-0 text-sm break-words">
                {kindLabel(resource.kind)}{" "}
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer" className="font-mono text-xs underline underline-offset-4 hover:text-foreground">
                    {resource.name}
                  </a>
                ) : (
                  <span className="font-mono text-xs">{resource.name}</span>
                )}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                {providerLabel(resource.provider)} · <Dot tone={tone} />
                <span className={cn(tone === "bad" && "font-medium text-destructive")}>{label}</span>
              </span>
            </span>
            {resource.note ? <span className={cn("text-xs break-words", tone === "bad" ? "text-destructive" : "text-muted-foreground")}>{resource.note}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
