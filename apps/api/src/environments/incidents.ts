import type { Env } from "../env.ts";

/**
 * A dev environment that does not run (structure plan 2.6, SD8; ADR 0072). The mirror only stored a failed deployment;
 * an incident is what follows from it: one open row per app, with the failed deployment as evidence and the ticket
 * that repairs it. Opening and closing is the business of work/dev-health.ts; this file only reads, so the merge
 * check (workflow/complete.ts) can ask without pulling in the workflow engine.
 */
export interface Incident {
  id: string;
  projectId: string;
  app: string;
  slot: string;
  deploymentId: number;
  sha: string | null;
  /** The run that failed, as GitHub links it. */
  logUrl: string | null;
  taskId: string | null;
  /** The repair ticket as people name it, e.g. MNP-12. */
  taskKey: string | null;
  taskTitle: string | null;
  openedAt: number;
}

interface Row {
  id: string;
  project_id: string;
  app: string;
  slot: string;
  deployment_id: number;
  sha: string | null;
  log_url: string | null;
  task_id: string | null;
  opened_at: number;
  project_key: string | null;
  number: number | null;
  title: string | null;
}

const asIncident = (row: Row): Incident => ({
  id: row.id,
  projectId: row.project_id,
  app: row.app,
  slot: row.slot,
  deploymentId: Number(row.deployment_id),
  sha: row.sha,
  logUrl: row.log_url,
  taskId: row.task_id,
  taskKey: row.project_key && row.number !== null ? `${row.project_key}-${Number(row.number)}` : null,
  taskTitle: row.title,
  openedAt: Number(row.opened_at),
});

/** The open incidents of one project, or of every project of the tenant; oldest first. */
export async function openIncidents(env: Env, tenantId: string, projectId = ""): Promise<Incident[]> {
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.project_id, i.app, i.slot, i.deployment_id, i.sha, i.log_url, i.task_id, i.opened_at, p.key AS project_key, t.number, t.title
       FROM deployment_incidents i
       LEFT JOIN tasks t ON t.tenant_id = i.tenant_id AND t.id = i.task_id
       LEFT JOIN projects p ON p.tenant_id = i.tenant_id AND p.id = i.project_id
      WHERE i.tenant_id = ? AND i.closed_at IS NULL AND (? = '' OR i.project_id = ?) ORDER BY i.opened_at, i.id LIMIT 200`,
  )
    .bind(tenantId, projectId, projectId)
    .all<Row>();
  return results.map(asIncident);
}

/** How an incident reads in one sentence: which app, since which deployment, and who repairs it. */
export function incidentText(incident: Pick<Incident, "app" | "deploymentId" | "taskKey">): string {
  const repair = incident.taskKey ? ` Die Reparatur ist Ticket ${incident.taskKey}.` : "";
  return `Dev läuft nicht: Das Deployment ${incident.deploymentId} der App „${incident.app}“ ist gescheitert.${repair}`;
}

/**
 * Why the project merges nothing right now, or null. A change that lands on a dev that does not run cannot be seen
 * working, and every further merge makes the cause harder to find. The repair ticket is the one exception: without
 * its merge dev would never run again.
 */
export async function mergeHold(env: Env, tenantId: string, projectId: string, taskId: string): Promise<string | null> {
  const open = await openIncidents(env, tenantId, projectId);
  if (!open.length || open.some((incident) => incident.taskId === taskId)) return null;
  const first = open[0] as Incident;
  return `${incidentText(first)} Bis Dev wieder läuft, wird in diesem Projekt nichts anderes gemergt; danach geht es von selbst weiter.`;
}
