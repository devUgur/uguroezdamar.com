import type { Env } from "../env.ts";
import { type Incident, openIncidents } from "../environments/incidents.ts";
import { emit } from "../events.ts";
import { advanceWaiting } from "../factory/runs.ts";
import { continueAfterDev, workflowCaller } from "../workflow/engine.ts";
import { createTask } from "./tasks.ts";
import { transitionTask } from "./transition.ts";
import { requestWake } from "./wake.ts";

/**
 * What follows a dev deployment (structure plan 2.6, SD8; ADR 0072). Until now a failed deployment was stored and
 * shown, and the project merged on. Now the state after a deployment counts: a dev that failed opens one incident
 * with one repair ticket, and the project merges nothing else until dev runs again (environments/incidents.ts).
 *
 * `followDev` compares what is with what should be, so it is safe to call after every deployment event and in the
 * cron: a second call with the same state changes nothing, and a lost event is made up by the next call.
 */
export interface DevFollowUp {
  /** Apps whose incident was opened by this call. */
  opened: string[];
  /** Apps whose dev runs again. */
  closed: string[];
  /** Tickets merged because the hold ended. */
  merged: number;
}

interface DevSlot {
  app: string;
  state: string;
  deployment_id: number | null;
  sha: string | null;
  environment: string | null;
  log_url: string | null;
}

/** After this long an incident without a ticket gets one on the next call: the first attempt failed half-way. */
const TICKET_RETRY_SECONDS = 60;

export async function followDev(env: Env, tenantId: string, projectId: string): Promise<DevFollowUp> {
  const result: DevFollowUp = { opened: [], closed: [], merged: 0 };
  const project = await env.DB.prepare("SELECT id, name, repo FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(tenantId, projectId).first<{ id: string; name: string; repo: string | null }>();
  if (!project) return result;
  const { results: slots } = await env.DB.prepare(
    `SELECT e.app, e.state, e.deployment_id, e.sha, e.environment, d.log_url
       FROM environments e LEFT JOIN deployments d ON d.tenant_id = e.tenant_id AND d.project_id = e.project_id AND d.id = e.deployment_id
      WHERE e.tenant_id = ? AND e.project_id = ? AND e.slot = 'dev' ORDER BY e.app`,
  )
    .bind(tenantId, projectId)
    .all<DevSlot>();
  const open = await openIncidents(env, tenantId, projectId);
  const now = Math.floor(Date.now() / 1000);

  for (const slot of slots) {
    const incident = open.find((entry) => entry.app === slot.app && entry.slot === "dev");
    if (slot.state === "failed" && slot.deployment_id !== null) {
      if (!incident) {
        if (await openIncident(env, tenantId, project, slot)) result.opened.push(slot.app);
      } else if (!incident.taskId && now - incident.openedAt > TICKET_RETRY_SECONDS) {
        await repairTicket(env, tenantId, project, incident.id, slot);
      }
    } else if (slot.state === "active" && incident) {
      await closeIncident(env, tenantId, incident, "dev läuft wieder");
      result.closed.push(slot.app);
    }
  }
  // An app that left the manifest has no dev any more: its incident holds nothing back.
  for (const incident of open.filter((entry) => !slots.some((slot) => slot.app === entry.app))) {
    await closeIncident(env, tenantId, incident, "App nicht mehr im Projekt");
    result.closed.push(incident.app);
  }
  // A run of the factory that waits for this project's first dev address looks again (factory/provision.ts, step "dev").
  await advanceWaiting(env, tenantId, projectId);
  if (result.closed.length && !(await openIncidents(env, tenantId, projectId)).length) {
    result.merged = (await continueAfterDev(env, tenantId, projectId)).merged;
  }
  return result;
}

/** Opens the incident of one app; false when another call was first (the unique index decides). */
async function openIncident(env: Env, tenantId: string, project: { id: string; name: string; repo: string | null }, slot: DevSlot): Promise<boolean> {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO deployment_incidents (id, tenant_id, project_id, app, slot, deployment_id, sha, log_url) VALUES (?, ?, ?, ?, 'dev', ?, ?, ?) ON CONFLICT DO NOTHING")
    .bind(id, tenantId, project.id, slot.app, slot.deployment_id, slot.sha, slot.log_url)
    .run();
  const mine = await env.DB.prepare("SELECT 1 FROM deployment_incidents WHERE tenant_id = ? AND id = ?").bind(tenantId, id).first();
  if (!mine) return false;
  const taskId = await repairTicket(env, tenantId, project, id, slot);
  // The repair is the project's next step: the autopilot looks at once, not with the clock's next tick.
  requestWake(tenantId, project.id);
  await emit(env, { tenantId, projectId: project.id, taskId: taskId ?? undefined, type: "deployment_incident", data: { state: "opened", app: slot.app, slot: "dev", deploymentId: slot.deployment_id, taskId } });
  return true;
}

/** The tickets whose commit this deployment was of, for the evidence: what was merged last. */
async function broughtBy(env: Env, tenantId: string, projectId: string, sha: string | null): Promise<string[]> {
  if (!sha) return [];
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT p.key AS project_key, t.number, t.title FROM work_links w
       JOIN tasks t ON t.tenant_id = w.tenant_id AND t.id = w.task_id JOIN projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id
      WHERE w.tenant_id = ? AND w.project_id = ? AND w.kind = 'commit' AND w.ref = ? LIMIT 3`,
  )
    .bind(tenantId, projectId, sha)
    .all<{ project_key: string | null; number: number | null; title: string }>();
  return results.map((row) => `${row.project_key && row.number !== null ? `${row.project_key}-${Number(row.number)} ` : ""}„${row.title}“`);
}

/**
 * The one ticket of an incident: urgent, ready and without a sprint, so the next step of the project is this repair.
 * The failed run is its evidence. Returns the ticket's id, or null when it could not be made (the next call tries again).
 */
async function repairTicket(env: Env, tenantId: string, project: { id: string; name: string; repo: string | null }, incidentId: string, slot: DevSlot): Promise<string | null> {
  const sha = slot.sha ?? "";
  const commit = sha && project.repo ? `Commit ${sha.slice(0, 7)} (https://github.com/${project.repo}/commit/${sha})` : sha ? `Commit ${sha.slice(0, 7)}` : "Commit unbekannt";
  const brought = await broughtBy(env, tenantId, project.id, slot.sha);
  const description = [
    `Das Dev-Deployment der App „${slot.app}“ ist gescheitert. Solange Dev nicht läuft, mergt die Plattform in „${project.name}“ nichts außer diesem Ticket.`,
    "",
    "Beleg:",
    `- Deployment ${slot.deployment_id}${slot.environment ? ` in der Umgebung ${slot.environment}` : ""}, ${commit}`,
    `- Lauf: ${slot.log_url ?? "kein Link gemeldet; siehe die Deployments des Repositorys auf GitHub"}`,
    ...(brought.length ? [`- Mit diesem Commit kam: ${brought.join(", ")}`] : []),
    "",
    "Vorgehen: Lies den Lauf, finde die Ursache und behebe sie auf einem eigenen Branch. Liegt sie nicht im Code (ein Zugang fehlt, der Anbieter antwortet nicht), schreibe das mit dem Beleg ins Ticket und frage Ugur.",
  ].join("\n");
  const created = await createTask(env, workflowCaller(tenantId), {
    projectId: project.id,
    title: `Dev läuft nicht: App „${slot.app}“`.slice(0, 200),
    description,
    acceptanceCriteria: `Das Dev-Deployment der App „${slot.app}“ läuft wieder durch: In der Projektakte steht Dev auf „aktiv“.`,
    priority: "urgent",
    role: "devops",
  });
  if ("error" in created) {
    console.error("[dev-health] repair ticket not created", project.id, created.error);
    return null;
  }
  const taskId = created.task.id;
  await transitionTask(env, { tenantId, taskId, from: ["backlog"], to: "ready", source: "workflow", actor: "platform", reason: "Dev läuft nicht", evidence: `deployment:${slot.deployment_id}` });
  await env.DB.prepare("UPDATE deployment_incidents SET task_id = ? WHERE tenant_id = ? AND id = ? AND task_id IS NULL").bind(taskId, tenantId, incidentId).run();
  return taskId;
}

async function closeIncident(env: Env, tenantId: string, incident: Incident, reason: string): Promise<void> {
  await env.DB.prepare("UPDATE deployment_incidents SET closed_at = unixepoch() WHERE tenant_id = ? AND id = ? AND closed_at IS NULL").bind(tenantId, incident.id).run();
  await emit(env, { tenantId, projectId: incident.projectId, taskId: incident.taskId ?? undefined, type: "deployment_incident", data: { state: "closed", app: incident.app, slot: incident.slot, deploymentId: incident.deploymentId, taskId: incident.taskId, reason } });
}
