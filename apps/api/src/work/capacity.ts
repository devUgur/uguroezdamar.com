import type { Env } from "../env.ts";
import { TICKET_FLOWS_SQL } from "../workflow/flows.ts";

/**
 * Sprint capacity from what the team really delivered (ADR 0058, B4): the mean of the last three finished sprints of a
 * project, the "yesterday's weather" pattern (scruminc.com/yesterdays-weather). Points and tickets both, because
 * throughput in tickets needs no estimate. Nothing here calls a model.
 */
export interface SprintReport {
  ticketsPlanned: number;
  ticketsDone: number;
  pointsPlanned: number;
  pointsDone: number;
  /** QA rounds that sent a ticket back, summed over the sprint. */
  rework: number;
  /** From start to end, rounded up; at least one. */
  days: number;
}

export interface Capacity {
  /** Mean points done per sprint, null without a finished sprint. */
  points: number | null;
  tickets: number | null;
  /** How many finished sprints the mean is of (0 to 3). */
  sprints: number;
}

/** Writes the report of a sprint that has just finished. */
export async function writeSprintReport(env: Env, tenantId: string, sprintId: string): Promise<SprintReport | null> {
  const row = await env.DB.prepare(
    `SELECT s.starts_at, s.updated_at,
            COUNT(t.id) AS planned, SUM(CASE WHEN t.status = 'done' THEN 1 ELSE 0 END) AS done,
            COALESCE(SUM(t.story_points), 0) AS points, COALESCE(SUM(CASE WHEN t.status = 'done' THEN t.story_points ELSE 0 END), 0) AS points_done,
            (SELECT COALESCE(SUM(r.rework), 0) FROM workflow_runs r JOIN tasks x ON x.tenant_id = r.tenant_id AND x.id = r.task_id
              WHERE r.tenant_id = s.tenant_id AND r.kind IN ${TICKET_FLOWS_SQL} AND x.sprint_id = s.id) AS rework
       FROM sprints s LEFT JOIN tasks t ON t.tenant_id = s.tenant_id AND t.sprint_id = s.id AND t.kind IN ('story', 'task')
      WHERE s.tenant_id = ? AND s.id = ?
      GROUP BY s.id`,
  ).bind(tenantId, sprintId).first<{ starts_at: number | null; updated_at: number; planned: number; done: number | null; points: number; points_done: number; rework: number }>();
  if (!row) return null;
  const report: SprintReport = {
    ticketsPlanned: Number(row.planned),
    ticketsDone: Number(row.done ?? 0),
    pointsPlanned: Number(row.points),
    pointsDone: Number(row.points_done),
    rework: Number(row.rework),
    days: Math.max(1, Math.ceil((row.updated_at - (row.starts_at ?? row.updated_at)) / 86_400)),
  };
  await env.DB.prepare("UPDATE sprints SET report = ?, ends_at = COALESCE(ends_at, unixepoch()) WHERE tenant_id = ? AND id = ?").bind(JSON.stringify(report), tenantId, sprintId).run();
  return report;
}

/** The capacity of a project's next sprint, from its last three reports. */
export async function sprintCapacity(env: Env, tenantId: string, projectId: string): Promise<Capacity> {
  const { results } = await env.DB.prepare(
    "SELECT report FROM sprints WHERE tenant_id = ? AND project_id = ? AND status = 'done' AND report IS NOT NULL ORDER BY updated_at DESC, created_at DESC LIMIT 3",
  ).bind(tenantId, projectId).all<{ report: string }>();
  const reports = results.flatMap((row) => {
    try {
      return [JSON.parse(row.report) as SprintReport];
    } catch {
      return [];
    }
  });
  if (!reports.length) return { points: null, tickets: null, sprints: 0 };
  const mean = (values: number[]) => Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
  return { points: mean(reports.map((report) => report.pointsDone)), tickets: mean(reports.map((report) => report.ticketsDone)), sprints: reports.length };
}

/** One line for the planner; empty without history, so a first plan is not held to a made-up number. */
export function capacityLine(capacity: Capacity): string {
  if (!capacity.sprints) return "";
  return `Kapazität (Mittel der letzten ${capacity.sprints} Sprints): ${capacity.tickets} Tickets, ${capacity.points} Punkte je Sprint. Plane jeden Sprint höchstens so groß; mehr Arbeit heißt mehr Sprints.`;
}
