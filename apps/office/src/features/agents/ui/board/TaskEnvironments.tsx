import { CheckIcon, ExternalLinkIcon } from "lucide-react";
import { short, when } from "@/src/lib/time";
import type { TaskEnvironments as Deployed, TaskStage } from "../../types";
import { PreviewLinks } from "./PreviewLinks";

/** "14:02" today, "02.12." before: since when the work runs there. */
function sinceLabel(seconds: number): string {
  const date = new Date(seconds * 1000);
  const today = new Date().toDateString() === date.toDateString();
  return date.toLocaleString("de-DE", today ? { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" } : { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
}

/** A stage the work reached links to where that stage runs now; one it has not reached is a dash. */
function StageMark({ label, stage }: { label: string; stage: TaskStage | null }) {
  if (!stage) return <span className="text-muted-foreground">{label} –</span>;
  const title = `${label} seit ${when(stage.since)}${stage.sha ? ` · ${stage.sha}` : ""}${stage.url ? ` · ${stage.url}` : ""}`;
  const text = (
    <>
      {label} <CheckIcon aria-label="ausgeliefert" className="inline size-3.5 text-room-qa" /> seit {sinceLabel(stage.since)}
    </>
  );
  return (
    <span title={title}>
      {stage.url ? (
        <a href={stage.url} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {text}
          <ExternalLinkIcon aria-hidden className="ml-1 inline size-3 align-baseline text-muted-foreground" />
        </a>
      ) : (
        text
      )}
      {stage.sha ? <span className="font-mono text-muted-foreground"> ({short(stage.sha)})</span> : null}
    </span>
  );
}

/**
 * Where the ticket's work can be seen (ADR 0062, R8; ADR 0063): the previews of its open pull requests, then per app
 * since when on dev and in production, each a link to the running app. Shown once something of it was deployed.
 */
export function TaskEnvironments({ deployed }: { deployed: Deployed | null }) {
  const apps = deployed?.apps.filter((app) => app.dev || app.production) ?? [];
  const previews = deployed?.previews ?? [];
  if (!apps.length && !previews.length) return null;
  return (
    <section className="flex flex-col gap-2" aria-label="Umgebungen">
      <h3 className="font-sans text-sm font-medium">Umgebungen</h3>
      <PreviewLinks previews={previews} />
      {apps.length ? (
        <ul className="flex flex-col gap-0.5 text-sm">
          {apps.map((app) => (
            <li key={`${app.projectId}:${app.app}`} className="flex flex-wrap items-baseline gap-x-3">
              <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{app.app}</span>
              <StageMark label="Dev" stage={app.dev} />
              <StageMark label="Produktion" stage={app.production} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
