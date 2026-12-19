import Link from "next/link";
import { Badge } from "@ugur/ui";
import { MODE, modeOf } from "@/src/lib/mode";
import { projectFile } from "@/src/lib/scope";
import { ActionForm, InstantSelect } from "@/src/ui/ActionForm";
import { Block, Dot, listBox, Nothing, selectField, textLink } from "@/src/ui/parts";
import { setGrace } from "../actions";
import type { AutopilotProject } from "../types";

interface AutopilotBlockProps {
  /** Null when the agent API does not know the autopilot yet. */
  projects: AutopilotProject[] | null;
  canManage: boolean;
}

const GRACE = [0, 15, 30, 60, 240, 1440];
const graceLabel = (minutes: number) => (minutes === 0 ? "sofort" : minutes < 60 ? `${minutes} Min.` : minutes < 1440 ? `${minutes / 60} Std.` : "1 Tag");
const time = (at: number) => new Date(at * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });

/**
 * The mode of every project (structure plan S1) with what the platform last did by itself (ADR 0067). The mode is
 * picked on the project's page; here it is only shown, beside the one detail that belongs to the exceptions: how long
 * a question waits for the owner before the platform answers it with its own proposal.
 */
export function AutopilotBlock({ projects, canManage }: AutopilotBlockProps) {
  return (
    <Block
      title="Betriebsart je Projekt"
      hint="Gewählt wird sie in der Akte des Projekts. In „Begleitet“ und „Selbstständig“ gibt die Plattform Ziel, Entwurf, Plan und Rückblick selbst frei, startet Sprints und plant das nächste Vorhaben aus PRODUCT.md; Rückfragen beantwortet sie nach der Frist mit ihrem Vorschlag. Release und CI bleiben bei dir."
    >
      {projects?.length ? (
        <ul className={listBox}>
          {projects.map((project) => {
            const mode = modeOf(project.mode, project.enabled, project.autonomy);
            const state = project.pausedReason ? "paused" : mode === "off" ? "off" : "on";
            const last = project.log[0];
            return (
              <li key={project.projectId} className="grid items-center gap-x-4 gap-y-2 p-4 @2xl:grid-cols-[1fr_9rem]">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    <Dot tone={state === "on" ? "good" : state === "paused" ? "bad" : "quiet"} />
                    <span className="truncate">{project.name}</span>
                    <Badge variant={mode === "off" ? "outline" : "secondary"}>{state === "paused" ? `${MODE[mode].label} · pausiert` : MODE[mode].label}</Badge>
                    <Link href={projectFile(project.projectId)} className={`${textLink} text-xs font-normal text-muted-foreground`}>
                      {state === "paused" ? "Wieder einschalten" : "Ändern"}
                    </Link>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {project.pausedReason ?? (mode === "off" ? `${MODE.off.hint} ${MODE.off.yours}` : (project.lastNote ?? "Wartet auf den nächsten Takt (alle 5 Minuten)."))}
                  </p>
                  {last ? (
                    <p className="text-xs text-muted-foreground">
                      Zuletzt {time(last.at)}: {last.outcome === "done" ? "" : "Fehler bei "}
                      {last.detail ?? last.move}
                    </p>
                  ) : null}
                </div>
                <ActionForm action={setGrace} values={{ projectId: project.projectId }}>
                  <InstantSelect key={project.graceMinutes} name="value" defaultValue={String(project.graceMinutes)} disabled={!canManage || mode === "off"} aria-label={`Frist für Rückfragen in ${project.name}`} className={selectField}>
                    {[...new Set([...GRACE, project.graceMinutes])].sort((a, b) => a - b).map((minutes) => (
                      <option key={minutes} value={minutes}>
                        Frist {graceLabel(minutes)}
                      </option>
                    ))}
                  </InstantSelect>
                </ActionForm>
              </li>
            );
          })}
        </ul>
      ) : (
        <Nothing>{projects ? "Noch kein Projekt." : "Diese Agenten-API kennt die Betriebsart noch nicht."}</Nothing>
      )}
    </Block>
  );
}
