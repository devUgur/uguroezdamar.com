import { ActionForm, InstantSelect } from "@/src/ui/ActionForm";
import { Block, Dot, listBox, Nothing, selectField } from "@/src/ui/parts";
import { setAutopilot } from "../actions";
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
 * The autopilot per project (ADR 0067): on, the platform takes the next step itself where the owner would click
 * (goal, design, plan, review, questions after the grace period, sprints). Merge, release and CI stay his.
 */
export function AutopilotBlock({ projects, canManage }: AutopilotBlockProps) {
  return (
    <Block
      title="Autopilot je Projekt"
      hint="An: Ziel, Entwurf, Plan und Rückblick gibt die Plattform selbst frei, beantwortet Rückfragen nach der Frist mit dem Vorschlag, startet Sprints und plant das nächste Vorhaben aus PRODUCT.md. Einschalten hebt die Stufe auf Hoch. Merge, Release und CI bleiben bei dir."
    >
      {projects?.length ? (
        <ul className={listBox}>
          {projects.map((project) => {
            const state = project.pausedReason ? "paused" : project.enabled ? "on" : "off";
            const last = project.log[0];
            return (
              <li key={project.projectId} className="grid items-center gap-x-4 gap-y-2 p-4 @2xl:grid-cols-[1fr_9rem_9rem]">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 truncate text-sm font-medium">
                    <Dot tone={state === "on" ? "good" : state === "paused" ? "bad" : "quiet"} />
                    {project.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {project.pausedReason ?? (project.enabled ? (project.lastNote ?? "Wartet auf den nächsten Takt (alle 15 Minuten).") : "Aus: jeder nächste Schritt wartet auf dich.")}
                  </p>
                  {last ? (
                    <p className="text-xs text-muted-foreground">
                      Zuletzt {time(last.at)}: {last.outcome === "done" ? "" : "Fehler bei "}
                      {last.detail ?? last.move}
                    </p>
                  ) : null}
                </div>
                <ActionForm action={setAutopilot} values={{ projectId: project.projectId, field: "enabled" }}>
                  <InstantSelect key={state} name="value" defaultValue={project.enabled && !project.pausedReason ? "on" : "off"} disabled={!canManage} aria-label={`Autopilot von ${project.name}`} className={selectField}>
                    <option value="on">{state === "paused" ? "Wieder an" : "An"}</option>
                    <option value="off">{state === "paused" ? "Pausiert" : "Aus"}</option>
                  </InstantSelect>
                </ActionForm>
                <ActionForm action={setAutopilot} values={{ projectId: project.projectId, field: "grace" }}>
                  <InstantSelect key={project.graceMinutes} name="value" defaultValue={String(project.graceMinutes)} disabled={!canManage || !project.enabled} aria-label={`Frist für Rückfragen in ${project.name}`} className={selectField}>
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
        <Nothing>{projects ? "Noch kein Projekt." : "Diese Agenten-API kennt den Autopiloten noch nicht."}</Nothing>
      )}
    </Block>
  );
}
