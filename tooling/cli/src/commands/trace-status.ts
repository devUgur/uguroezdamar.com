import { agentApiTarget, type AgentApiTarget, callAgentApi } from "../lib/agent-api.ts";
import type { Stage } from "../lib/stages.ts";

/**
 * The tracing's state from the terminal (ADR 0062, H4; plan 14.3): `pnpm ugur trace status` shows per project what
 * GET /api/projects/:id/git/health says, `pnpm ugur trace sync <project>` reads a repository again, and
 * `pnpm ugur trace retry|dismiss <delivery>` deals with a delivery GitHub sent that failed. The API decides what is
 * wrong; this only shows it, and the smoke after a deploy uses the same answer.
 */
export interface GitHealth {
  ok: boolean;
  problems: string[];
  warnings: string[];
  project: { id: string; key: string | null; repo: string; integration: string };
  webhook: { lastAt: number | null; lastEvent: string | null };
  head: { branch: string; github: string | null; mirror: string | null; error: string | null };
  inbox: { failed: number; dead: number; lastError: string | null; deliveries?: { id: string; event: string; state: string; error: string | null; at: number }[] };
  closings: { waiting: number; failed: number; oldestAge: number | null; items: { key: string | null; title: string; rule: string; state: string; age: number }[] };
  sync: { done: boolean; commits: number; error: string | null } | null;
}

const short = (sha: string | null) => sha?.slice(0, 7) ?? "–";
/** "1 Commit", "3 Commits". */
export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "vor 3 Min." and the like, from seconds. */
export function ago(seconds: number): string {
  if (seconds < 90) return `vor ${Math.max(0, Math.round(seconds))} s`;
  if (seconds < 90 * 60) return `vor ${Math.round(seconds / 60)} Min.`;
  if (seconds < 36 * 3600) return `vor ${Math.round(seconds / 3600)} Std.`;
  return `vor ${Math.round(seconds / 86_400)} Tagen`;
}

/** The lines `trace status` prints for one project. */
export function describeHealth(health: GitHealth, now = Math.floor(Date.now() / 1000)): string[] {
  const { project, webhook, head, inbox, closings, sync } = health;
  const lines = [`${health.ok ? "✓" : "✗"} ${project.key ?? "—"}  ${project.id}  ${project.repo}`];
  lines.push(`    Webhook     ${webhook.lastAt ? `${ago(now - webhook.lastAt)} (${webhook.lastEvent})` : "noch keiner"}`);
  lines.push(`    ${head.branch.padEnd(11)} GitHub ${short(head.github)} · Spiegel ${short(head.mirror)}${head.github && head.github === head.mirror ? " ✓" : ""}`);
  lines.push(`    Eingang     ${inbox.failed} gescheitert, ${inbox.dead} tot${inbox.lastError ? ` (zuletzt: ${inbox.lastError.slice(0, 120)})` : ""}`);
  for (const delivery of inbox.deliveries ?? []) lines.push(`                ${delivery.state} ${delivery.event} ${delivery.id} ${ago(now - delivery.at)}: ${(delivery.error ?? "").slice(0, 80)}`);
  if (inbox.deliveries?.length) lines.push("                → pnpm ugur trace retry <id> | dismiss <id>");
  lines.push(`    Abschlüsse  ${closings.waiting} warten auf CI${closings.oldestAge !== null ? `, ältester ${ago(closings.oldestAge).replace("vor ", "seit ")}` : ""}, ${closings.failed} mit roter CI`);
  for (const item of closings.items.slice(0, 5)) lines.push(`                ${item.key ?? "?"} ${item.rule} ${item.state} ${ago(item.age)}: ${item.title.slice(0, 60)}`);
  if (sync) lines.push(`    Einlesen    ${sync.done ? "fertig" : "läuft"}, ${count(sync.commits, "Commit", "Commits")}${sync.error ? `, Fehler: ${sync.error}` : ""}`);
  for (const problem of health.problems) lines.push(`    ✗ ${problem}`);
  for (const warning of health.warnings) lines.push(`    ! ${warning}`);
  return lines;
}

/** A project's health, or why there is none. */
export async function projectHealth(target: AgentApiTarget, projectId: string): Promise<GitHealth | string> {
  const answer = await callAgentApi<GitHealth & { error?: string }>(target, `/api/projects/${encodeURIComponent(projectId)}/git/health`).catch((error: unknown) => error as Error);
  if (answer instanceof Error) return `Agenten-API nicht erreichbar: ${answer.message}`;
  if (answer.status !== 200) return `HTTP ${answer.status}${answer.body.error ? `: ${answer.body.error}` : ""}`;
  return answer.body;
}

/** `pnpm ugur trace status [<project>] [--stage]`: exit 1 when a project has a problem. */
export async function traceStatus(stage: Stage, only?: string): Promise<number> {
  const target = agentApiTarget(stage);
  if (!target) return 1;
  const projects = await callAgentApi<{ id: string; repo: string | null; status?: string }[]>(target, "/api/projects").catch(() => null);
  if (!projects || projects.status !== 200 || !Array.isArray(projects.body)) {
    console.error(`Projekte nicht gelesen${projects ? ` (HTTP ${projects.status})` : ""}.`);
    return 1;
  }
  const chosen = projects.body.filter((project) => project.repo && (!only || project.id === only));
  if (only && !chosen.length) {
    console.error(`${only} gibt es nicht oder es hat kein Repository (${stage}).`);
    return 1;
  }
  console.log(`Nachverfolgung auf ${stage} (${target.url})\n`);
  let unhealthy = 0;
  for (const project of chosen) {
    const health = await projectHealth(target, project.id);
    if (typeof health === "string") {
      console.log(`? ${project.id}  ${project.repo}\n    ${health}`);
      unhealthy += 1;
      continue;
    }
    console.log(describeHealth(health).join("\n"));
    if (!health.ok) unhealthy += 1;
  }
  console.log(unhealthy ? `\n${unhealthy} von ${chosen.length} Projekten brauchen Hilfe.` : `\nAlle ${chosen.length} Projekte gesund.`);
  return unhealthy ? 1 : 0;
}

interface SyncReport {
  commits?: number;
  changed?: number;
  error?: string | null;
  report?: { error?: string };
}

/** `pnpm ugur trace sync <project> [--stage]`: reads the repository again, as the owner. */
export async function traceSync(stage: Stage, projectId: string | undefined): Promise<number> {
  if (!projectId) {
    console.error("Usage: pnpm ugur trace sync <projekt> [--stage dev|prod]");
    return 1;
  }
  const target = agentApiTarget(stage);
  if (!target) return 1;
  const answer = await callAgentApi<SyncReport>(target, `/api/projects/${encodeURIComponent(projectId)}/git/sync`, { method: "POST", scopes: ["github:write"] })
    .catch((error: unknown) => error as Error);
  if (answer instanceof Error) {
    console.error(`Agenten-API nicht erreichbar: ${answer.message}`);
    return 1;
  }
  if (answer.status !== 200) {
    console.error(`Einlesen gescheitert (HTTP ${answer.status}): ${answer.body.error ?? "ohne Grund"}`);
    return 1;
  }
  console.log(`${projectId}: ${count(answer.body.commits ?? 0, "Commit", "Commits")} gelesen, ${answer.body.changed ?? 0} geändert${answer.body.error ? `; Fehler: ${answer.body.error}` : ""}.`);
  console.log(`Stand danach: pnpm ugur trace status ${projectId} --stage ${stage}`);
  return 0;
}

/**
 * `pnpm ugur trace retry|dismiss <delivery> [--stage]`: runs a failed or dead delivery again, or gives it up for good
 * (the platform's owner only). The ids are in `trace status`.
 */
export async function traceDelivery(stage: Stage, action: "retry" | "dismiss", delivery: string | undefined): Promise<number> {
  if (!delivery || !/^[A-Za-z0-9-]{1,80}$/.test(delivery)) {
    console.error(`Usage: pnpm ugur trace ${action} <zustellung> [--stage dev|prod]`);
    return 1;
  }
  const target = agentApiTarget(stage);
  if (!target) return 1;
  const answer = await callAgentApi<{ state?: string; error?: string }>(target, `/api/github/inbox/${delivery}/${action}`, { method: "POST", scopes: ["github:write"] })
    .catch((error: unknown) => error as Error);
  if (answer instanceof Error) {
    console.error(`Agenten-API nicht erreichbar: ${answer.message}`);
    return 1;
  }
  if (answer.status !== 200) {
    console.error(`${delivery}: HTTP ${answer.status}, ${answer.body.error ?? "ohne Grund"}`);
    return 1;
  }
  console.log(`${delivery}: ${answer.body.state ?? "?"}${answer.body.error ? ` (${answer.body.error})` : ""}`);
  return answer.body.state === "processed" || answer.body.state === "ignored" ? 0 : 1;
}
