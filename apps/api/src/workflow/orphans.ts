import type { Env } from "../env.ts";
import { transitionTask } from "../work/transition.ts";
import { OPEN } from "./run-store.ts";

/**
 * Tickets in QA without anything that runs their QA: no open flow and no running review. Only a flow or the reviewer
 * hand-over puts a ticket into QA (work/tasks.ts), so such a ticket is left over from a flow that ended without taking
 * it along, e.g. one cancelled before cancelWorkflow moved its ticket. It looked busy for good, and the situation and
 * the autopilot started nothing else in its project. The clock moves it back to the backlog after a quiet hour.
 *
 * In progress and review are left alone: Git moves tickets there for work outside the platform (trace/rules.ts).
 */
export const ORPHAN_QUIET_SECONDS = 3_600;

export async function releaseOrphanTickets(env: Env, now = Math.floor(Date.now() / 1000)): Promise<number> {
  const { results: tenants } = await env.DB.prepare("SELECT DISTINCT tenant_id FROM tasks WHERE tenant_id IS NOT NULL AND status = 'qa'").all<{ tenant_id: string }>();
  let released = 0;
  for (const { tenant_id: tenantId } of tenants) {
    released += await transitionTask(env, {
      tenantId,
      where: {
        sql: `kind IN ('task', 'story') AND updated_at < ?
          AND NOT EXISTS (SELECT 1 FROM workflow_runs w WHERE w.tenant_id = tasks.tenant_id AND w.task_id = tasks.id AND w.status IN ${OPEN})
          AND NOT EXISTS (SELECT 1 FROM task_reviews r WHERE r.task_id = tasks.id AND r.status = 'running')`,
        binds: [now - ORPHAN_QUIET_SECONDS],
      },
      from: ["qa"],
      to: "backlog",
      source: "workflow",
      actor: "platform",
      reason: "Kein Ablauf mehr, Ticket stand noch in QA",
    });
  }
  return released;
}
