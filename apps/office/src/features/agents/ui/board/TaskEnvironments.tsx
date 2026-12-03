"use client";

import { useEffect, useState } from "react";
import { CheckIcon } from "lucide-react";
import { short, when } from "@/src/lib/time";
import { loadTaskEnvironments } from "../../actions";
import type { TaskEnvironments as Deployed } from "../../types";

type Stage = { since: number; sha: string | null } | null;

/** "14:02" today, "02.12." before: since when the work runs there. */
function sinceLabel(seconds: number): string {
  const date = new Date(seconds * 1000);
  const today = new Date().toDateString() === date.toDateString();
  return date.toLocaleString("de-DE", today ? { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" } : { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
}

function StageMark({ label, stage }: { label: string; stage: Stage }) {
  if (!stage) return <span className="text-muted-foreground">{label} –</span>;
  return (
    <span title={`${label} seit ${when(stage.since)}${stage.sha ? ` · ${stage.sha}` : ""}`}>
      {label} <CheckIcon aria-label="ausgeliefert" className="inline size-3.5 text-room-qa" /> seit {sinceLabel(stage.since)}
      {stage.sha ? <span className="font-mono text-muted-foreground"> ({short(stage.sha)})</span> : null}
    </span>
  );
}

/**
 * Where the ticket's work runs (ADR 0062, R8; ADR 0063, E2): per app since when on dev and in production. Shown once
 * something of it was deployed; until then the ticket stays as it was. `version` reloads it when the ticket changed.
 */
export function TaskEnvironments({ taskId, version }: { taskId: string; version: number }) {
  const [deployed, setDeployed] = useState<Deployed | null>(null);
  useEffect(() => {
    let current = true;
    void loadTaskEnvironments(taskId).then((answer) => {
      if (current) setDeployed(answer);
    });
    return () => {
      current = false;
    };
  }, [taskId, version]);
  const apps = deployed?.apps.filter((app) => app.dev || app.production) ?? [];
  if (!apps.length) return null;
  return (
    <section className="flex flex-col gap-1" aria-label="Ausgeliefert">
      <h3 className="font-sans text-sm font-medium">Ausgeliefert</h3>
      <ul className="flex flex-col gap-0.5 text-sm">
        {apps.map((app) => (
          <li key={`${app.projectId}:${app.app}`} className="flex flex-wrap items-baseline gap-x-3">
            <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{app.app}</span>
            <StageMark label="dev" stage={app.dev} />
            <StageMark label="Produktion" stage={app.production} />
          </li>
        ))}
      </ul>
    </section>
  );
}
