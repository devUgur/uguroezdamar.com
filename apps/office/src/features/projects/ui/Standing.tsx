import Link from "next/link";
import { Badge } from "@ugur/ui";
import { projectFile } from "@/src/lib/scope";
import { ago } from "@/src/lib/time";
import { listBox, Nothing, textLink } from "@/src/ui/parts";
import { safeUrl } from "../factory-types";
import type { DevIncident, NextStep, ProjectStanding } from "../types";

const MAX_WAITS = 5;
const ID = /^[A-Za-z0-9-]{1,60}$/;
/** Reasons that are settled in the part Verbindungen of the file (structure plan S6). */
const AT_CONNECTIONS = ["connection", "no_binding"];

/** Where in the office a step or a waiting ticket is decided; the board of the project when nothing nearer is known. */
export function placeOf(projectId: string, target: Pick<NextStep, "targetId" | "on">): string {
  const project = encodeURIComponent(projectId);
  const id = target.targetId && ID.test(target.targetId) ? target.targetId : null;
  if (target.on === "goal") return "#ziel";
  if (id && target.on === "initiative") return `/?project=${project}&select=initiative:${id}`;
  if (id && (target.on === "ticket" || !target.on)) return `/?project=${project}&view=board&select=task:${id}`;
  return `/?project=${project}&view=board`;
}

/** Dev does not run (structure plan S7, SD8): what failed, the one repair ticket, and the run as proof. */
function DevDown({ incident, projectId }: { incident: DevIncident; projectId: string }) {
  const log = safeUrl(incident.logUrl);
  return (
    <div role="alert" className="flex flex-col gap-1 rounded-lg border border-destructive/40 bg-card/60 p-4">
      <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
        Dev läuft nicht
        <Badge variant="destructive">Merges angehalten</Badge>
        <span className="text-xs font-normal text-muted-foreground">seit {ago(incident.since)}</span>
      </p>
      {/* The API's sentence opens with the words of the heading above. */}
      <p className="text-sm text-muted-foreground">{incident.text.replace(/^Dev läuft nicht:\s*/, "")}</p>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {incident.taskId ? (
          <Link href={placeOf(projectId, { targetId: incident.taskId, on: "ticket" })} className={textLink}>
            Reparatur-Ticket{incident.taskKey ? ` ${incident.taskKey}` : ""} öffnen
          </Link>
        ) : null}
        {log ? (
          <a href={log} target="_blank" rel="noreferrer" className={textLink}>
            Gescheiterter Lauf bei GitHub
          </a>
        ) : null}
      </p>
    </div>
  );
}

interface StandingProps {
  /** Null when the agent API could not say. */
  standing: ProjectStanding | null;
  projectId: string;
}

/**
 * How the project stands (structure plan 3.5; platform masterplan R3): whether somebody works, otherwise the reason it
 * waits, the steps that are due and the tickets that do not run, each with its reason. The API decides all of it; this
 * only shows it and leads to the place where the step is taken.
 */
export function Standing({ standing, projectId }: StandingProps) {
  if (!standing) return <Nothing>Das Lagebild ist gerade nicht abrufbar.</Nothing>;
  const { waiting, next, waits = [] } = standing;
  const rest = waits.length - MAX_WAITS;
  return (
    <div className="flex flex-col gap-3">
      {standing.incident ? <DevDown incident={standing.incident} projectId={projectId} /> : null}
      <div className="flex flex-col gap-1 rounded-lg border border-border/60 bg-card/60 p-4">
        {waiting ? (
          <>
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
              {waiting.label}
              <Badge variant="outline">wartet</Badge>
            </p>
            <p className="text-sm text-muted-foreground">{waiting.text}</p>
            {AT_CONNECTIONS.includes(waiting.code) ? (
              <p className="text-sm">
                <Link href={projectFile(projectId, "connections")} className={textLink}>
                  Verbindungen dieses Projekts ansehen
                </Link>
              </p>
            ) : null}
          </>
        ) : waiting === null ? (
          <>
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
              Es wird gearbeitet
              <Badge variant="secondary">läuft</Badge>
            </p>
            <p className="text-sm text-muted-foreground">Mindestens ein Ticket oder eine Planung läuft gerade.</p>
          </>
        ) : (
          // An agent API from before the reasons (structure plan S2): the steps below still say what is due.
          <p className="text-sm text-muted-foreground">Diese Agenten-API nennt noch keinen Grund fürs Warten.</p>
        )}
      </div>

      {next.length ? (
        <ul className={listBox} aria-label="Jetzt dran">
          {next.map((step, index) => (
            <li key={`${step.kind}:${step.targetId ?? index}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm">
                  {index === 0 ? <span className="text-xs text-muted-foreground">Jetzt dran: </span> : null}
                  {step.label}
                </span>
                {step.stuck || step.detail ? <span className="block text-xs text-muted-foreground">{step.stuck ?? step.detail}</span> : null}
              </span>
              <Link href={placeOf(projectId, step)} className={`${textLink} text-xs text-muted-foreground`}>
                Öffnen
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      {waits.length ? (
        <ul className={listBox} aria-label="Tickets, die warten">
          {waits.slice(0, MAX_WAITS).map((wait) => (
            <li key={wait.taskId} className="flex flex-col gap-0.5 px-4 py-3">
              <span className="flex flex-wrap items-baseline justify-between gap-x-4">
                <Link href={placeOf(projectId, { targetId: wait.taskId, on: "ticket" })} className={`${textLink} min-w-0 truncate text-sm`}>
                  {wait.title}
                </Link>
                <span className="text-xs text-muted-foreground">{wait.label}</span>
              </span>
              <span className="text-xs text-muted-foreground">{wait.text}</span>
            </li>
          ))}
          {rest > 0 ? (
            <li className="px-4 py-2.5 text-xs text-muted-foreground">
              {rest === 1 ? "Ein weiteres Ticket wartet" : `${rest} weitere Tickets warten`};{" "}
              <Link href={`/?project=${encodeURIComponent(projectId)}&view=board`} className={textLink}>
                alle auf der Tafel
              </Link>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
