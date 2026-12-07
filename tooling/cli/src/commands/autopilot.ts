import { agentApi } from "../lib/agent-api.ts";
import type { Stage } from "../lib/stages.ts";

/**
 * `pnpm ugur autopilot status|mode|on|off|run [<projekt>] [--stage]` (ADR 0067): the autopilot of the agent API, per
 * project. `mode <projekt> aus|begleitet|selbststaendig` sets how the project runs (ADR 0071): switch and level
 * together. "on|off" are its short forms: "on" makes a project guided unless it already merges by itself (the API
 * routes both through the mode, structure plan 2.6). Only names and states are printed.
 */
const MODES: Record<string, { id: string; label: string }> = {
  aus: { id: "off", label: "Aus" },
  begleitet: { id: "guided", label: "Begleitet" },
  selbststaendig: { id: "autonomous", label: "Selbstständig" },
};
interface Project {
  projectId: string;
  name: string;
  /** Missing from an API before the structure plan's S1. */
  mode?: string;
  autonomy?: string;
  ownerMerges?: boolean;
  enabled: boolean;
  graceMinutes: number;
  pausedReason: string | null;
  lastNote: string | null;
  lastTickAt: number | null;
  log: { move: string; outcome: string; detail: string | null; at: number }[];
}

const OWNER = ["organization:write", "github:write"];
const time = (at: number) => new Date(at * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });

export async function autopilot(stage: Stage, action: string | undefined, projectId: string | undefined, value?: string): Promise<number> {
  if (action === "mode") {
    const mode = MODES[(value ?? "").toLowerCase().replace("ä", "ae")];
    if (!projectId || !mode) {
      console.error("Usage: pnpm ugur autopilot mode <projekt> aus|begleitet|selbststaendig [--stage dev|prod]");
      return 1;
    }
    const result = await agentApi<{ autonomy?: string; merged?: number; waiting?: number; error?: string }>(stage, `/api/projects/${encodeURIComponent(projectId)}/mode`, { method: "PUT", body: { mode: mode.id }, scopes: OWNER });
    if (!result || result.status !== 200) {
      console.error(`${projectId}: ${result?.body.error ?? `HTTP ${result?.status ?? "?"}`}`);
      return 1;
    }
    const merged = result.body.merged ? `, ${result.body.merged} wartende Tickets gemergt` : "";
    const waiting = result.body.waiting ? `, ${result.body.waiting} warten weiter auf deinen Merge` : "";
    console.log(`${projectId}: Betriebsart ${mode.label}${result.body.autonomy ? ` (Stufe ${result.body.autonomy})` : ""}${merged}${waiting}`);
    return 0;
  }
  if (action === "on" || action === "off") {
    if (!projectId) {
      console.error(`Usage: pnpm ugur autopilot ${action} <projekt|all> [--stage dev|prod]`);
      return 1;
    }
    const list = await agentApi<{ projects: Project[] }>(stage, "/api/autopilot");
    if (!list || list.status !== 200) return report(list?.status);
    const targets = projectId === "all" ? list.body.projects.map((project) => project.projectId) : [projectId];
    for (const id of targets) {
      const result = await agentApi<{ autonomy?: string; error?: string }>(stage, `/api/projects/${encodeURIComponent(id)}/autopilot`, { method: "PUT", body: { enabled: action === "on" }, scopes: OWNER });
      if (!result || result.status !== 200) {
        console.error(`${id}: ${result?.body.error ?? `HTTP ${result?.status ?? "?"}`}`);
        return 1;
      }
      console.log(`${id}: Betriebsart ${action === "off" ? "Aus" : result.body.autonomy === "max" ? "Selbstständig" : "Begleitet"}`);
    }
    return 0;
  }
  if (action === "run") {
    const result = await agentApi<{ results: { projectId: string; move: string | null; outcome: string; detail: string }[] }>(stage, "/api/autopilot/run", { method: "POST", body: { projectId: projectId ?? "" }, scopes: OWNER });
    if (!result || result.status !== 200) return report(result?.status);
    if (!result.body.results.length) console.log("Kein Projekt mit eingeschaltetem Autopiloten.");
    for (const entry of result.body.results) console.log(`${entry.projectId}: ${entry.outcome}${entry.move ? ` (${entry.move})` : ""} – ${entry.detail}`);
    return 0;
  }
  if (action && action !== "status") {
    console.error("Usage: pnpm ugur autopilot status|mode|on|off|run [<projekt>] [--stage dev|prod]");
    return 1;
  }
  const list = await agentApi<{ projects: Project[] }>(stage, "/api/autopilot");
  if (!list || list.status !== 200) return report(list?.status);
  console.log(`Autopilot auf ${stage}\n`);
  for (const project of list.body.projects.filter((entry) => !projectId || entry.projectId === projectId)) {
    const label = Object.values(MODES).find((mode) => mode.id === project.mode)?.label;
    const run = label ? `${label}${project.ownerMerges ? ", Merge immer durch dich" : ""}` : project.enabled ? "an" : "aus";
    const state = project.pausedReason ? `${run}, pausiert` : run;
    console.log(`${project.enabled && !project.pausedReason ? "●" : "○"} ${project.projectId}  ${state}${project.enabled ? `, Frist ${project.graceMinutes} Min.` : ""}`);
    if (project.pausedReason) console.log(`    ${project.pausedReason}`);
    if (project.lastNote) console.log(`    zuletzt${project.lastTickAt ? ` ${time(project.lastTickAt)}` : ""}: ${project.lastNote}`);
    for (const entry of project.log.slice(0, 5)) console.log(`    ${time(entry.at)}  ${entry.outcome === "done" ? "✓" : "✗"} ${entry.move}${entry.detail ? `  ${entry.detail.slice(0, 120)}` : ""}`);
  }
  return 0;
}

function report(status: number | undefined): number {
  console.error(status === undefined ? "Die Agenten-API ist nicht erreichbar." : `Die Agenten-API antwortet mit HTTP ${status}. Ist der Autopilot schon ausgeliefert?`);
  return 1;
}
