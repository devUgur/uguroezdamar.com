import type { Env } from "../env.ts";
import { ASIDE_MARK } from "../work/autopilot-plan.ts";
import { transitionTask } from "../work/transition.ts";
import { replanAside } from "./engine.ts";
import { OPEN } from "./run-store.ts";

/**
 * Tickets in QA without anything that runs their QA: no open flow and no running review. Only a flow or the reviewer
 * hand-over puts a ticket into QA (work/tasks.ts), so such a ticket is left over from a flow that ended without taking
 * it along, e.g. one cancelled before cancelWorkflow moved its ticket. It looked busy for good, and the situation and
 * the autopilot started nothing else in its project. The clock moves it back to the backlog after a quiet hour.
 *
 * In progress and review are Git's states too: it moves tickets there for work outside the platform (trace/rules.ts).
 * A ticket there is released only when the platform itself left it: no flow is open, its last flow ended cancelled or
 * failed, and the last change of its status came from a flow or from a bot's push, not from a person's push or the
 * owner's hand. That is what a late push of the platform's App made of a ticket the autopilot had just laid aside (dev,
 * 08.12.2026: two tickets of video-studio stood "in progress" for three days and held their project).
 */
export const ORPHAN_QUIET_SECONDS = 3_600;

export async function releaseOrphanTickets(env: Env, now = Math.floor(Date.now() / 1000)): Promise<number> {
  const { results: tenants } = await env.DB.prepare("SELECT DISTINCT tenant_id FROM tasks WHERE tenant_id IS NOT NULL AND status IN ('qa', 'in_progress', 'review')").all<{ tenant_id: string }>();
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
    released += await transitionTask(env, {
      tenantId,
      where: {
        sql: `kind IN ('task', 'story') AND updated_at < ?
          AND NOT EXISTS (SELECT 1 FROM workflow_runs w WHERE w.tenant_id = tasks.tenant_id AND w.task_id = tasks.id AND w.status IN ${OPEN})
          AND (SELECT w.status FROM workflow_runs w WHERE w.tenant_id = tasks.tenant_id AND w.task_id = tasks.id ORDER BY w.created_at DESC, w.updated_at DESC LIMIT 1) IN ('cancelled', 'failed')
          AND COALESCE((SELECT CASE WHEN x.source = 'workflow' OR (x.source = 'git' AND x.actor LIKE '%[bot]') THEN 1 ELSE 0 END
                          FROM task_transitions x WHERE x.tenant_id = tasks.tenant_id AND x.task_id = tasks.id ORDER BY x.id DESC LIMIT 1), 1) = 1`,
        binds: [now - ORPHAN_QUIET_SECONDS],
      },
      from: ["in_progress", "review"],
      to: "backlog",
      source: "workflow",
      actor: "platform",
      reason: "Kein Ablauf mehr, Ticket stand noch in Arbeit",
    });
  }
  return released + (await releaseStrandedTickets(env));
}

/**
 * Tickets of an active sprint that wait for a ticket the autopilot laid aside: it lies in the backlog, in no sprint,
 * and nothing will start it, so they would wait for good and their sprint would never end. The autopilot takes the
 * dependents of the same sprint along when it lays a ticket aside; one in a later sprint was left, and when that sprint
 * began it stood still (video-studio, 08.12.2026: VS-28 waited for VS-27). They follow their dependency into the
 * backlog with the reason, and the planner gets the plan again, as after every lay-aside (engine.ts, replanAside).
 */
export async function releaseStrandedTickets(env: Env): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT t.tenant_id, t.id, t.sprint_id, b.title AS waits_for
       FROM tasks t
       JOIN sprints s ON s.tenant_id = t.tenant_id AND s.id = t.sprint_id AND s.status = 'active'
       JOIN task_dependencies d ON d.tenant_id = t.tenant_id AND d.task_id = t.id
       JOIN tasks b ON b.tenant_id = d.tenant_id AND b.id = d.depends_on AND b.status = 'backlog' AND b.sprint_id IS NULL AND b.output LIKE ?
      WHERE t.tenant_id IS NOT NULL AND t.kind IN ('task', 'story') AND t.status IN ('ready', 'backlog')
        AND NOT EXISTS (SELECT 1 FROM workflow_runs w WHERE w.tenant_id = t.tenant_id AND w.task_id = t.id AND w.status IN ${OPEN})
      LIMIT 50`,
  ).bind(`%${ASIDE_MARK}%`).all<{ tenant_id: string; id: string; sprint_id: string; waits_for: string }>();
  for (const row of results) {
    const note = `Hängt an „${row.waits_for}“, das der Autopilot ${ASIDE_MARK} hat.`;
    await transitionTask(env, { tenantId: row.tenant_id, taskId: row.id, from: ["ready"], to: "backlog", source: "workflow", actor: "platform", reason: "hängt an einem zurückgelegten Ticket" });
    await env.DB.prepare("UPDATE tasks SET sprint_id = NULL, output = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status = 'backlog'").bind(note, row.tenant_id, row.id).run();
    await replanAside(env, row.tenant_id, { taskId: row.id, sprintId: row.sprint_id }).catch((error: unknown) => {
      console.error("[workflow] stranded ticket not planned again", error instanceof Error ? error.message : error);
    });
  }
  return results.length;
}
