"use client";

import { cn } from "@ugur/core";
import type { DeliveryStep } from "../../types";
import { duration, MACHINE_PHASES, progressLine } from "./progress";
import { useNow } from "./useNow";

/** The same in one line without words: how far the job on a machine is. */
export function StepBar({ step }: { step: DeliveryStep }) {
  const reached = step.progress ? MACHINE_PHASES.findIndex((entry) => entry.phase === step.progress?.phase) : -1;
  return (
    <div role="img" aria-label={`Phase ${Math.max(1, reached + 1)} von ${MACHINE_PHASES.length}`} className="grid grid-cols-4 gap-1">
      {MACHINE_PHASES.map((entry, index) => (
        <span key={entry.phase} title={entry.label} className={cn("h-1 rounded-full bg-border", index < reached && "bg-foreground", index === reached && "bg-foreground motion-safe:animate-pulse")} />
      ))}
    </div>
  );
}

/** A running step as it happens: what, where and since when, and on a machine the phases of its job. */
export function StepProgress({ step }: { step: DeliveryStep }) {
  const now = useNow(true);
  const { progress } = step;
  const reached = progress ? MACHINE_PHASES.findIndex((entry) => entry.phase === progress.phase) : -1;
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <p className="text-muted-foreground">{progressLine(step, now)}</p>
      {progress ? (
        <ol className="grid grid-cols-4 gap-1" aria-label="Phasen des Auftrags">
          {MACHINE_PHASES.map((entry, index) => (
            <li key={entry.phase} aria-current={index === reached ? "step" : undefined} className={cn("flex min-w-0 flex-col gap-1", index > reached && "text-muted-foreground")}>
              <span aria-hidden className={cn("h-1 rounded-full bg-border", index < reached && "bg-foreground", index === reached && "bg-foreground motion-safe:animate-pulse")} />
              <span className={cn("truncate text-[11px]", index === reached && "font-medium")} title={entry.label}>
                {entry.label}
                {index < reached ? <span className="sr-only"> (fertig)</span> : null}
              </span>
              {index === reached && now !== null ? <span className="text-[11px] text-muted-foreground">{duration(now - progress.since)}</span> : null}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
