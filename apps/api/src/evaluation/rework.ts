import type { Env } from "../env.ts";
import { claimsByTask } from "../work/claims.ts";
import { DELIVERY_FLOWS_SQL } from "../workflow/flows.ts";

/**
 * Rework per ticket (hardening plan H5c): how many rounds a ticket went back to its developer, and which claims of
 * its contract QA found not met. Counted, not judged: the rounds are the ones the delivery engine recorded.
 */
export interface TicketRework {
  taskId: string;
  title: string;
  projectId: string | null;
  status: string;
  /** Rounds back to the developer: QA's returns and merge conflicts, over all deliveries of the ticket. */
  rounds: number;
  /** The claims QA found not met at least once, with how often and where they stand now. */
  claims: { key: string; failures: number; state: string }[];
  at: number;
}

export interface Rework {
  /** Tickets with a delivery in the span. */
  tickets: number;
  /** Of those, the ones that went back at least once. */
  reworked: number;
  rounds: number;
  /** Rounds per ticket; null without a ticket. */
  meanRounds: number | null;
  list: TicketRework[];
}

const LISTED = 20;

export function rework(rows: readonly Omit<TicketRework, "claims">[], failed: ReadonlyMap<string, TicketRework["claims"]>): Rework {
  const rounds = rows.reduce((sum, row) => sum + row.rounds, 0);
  const list = rows
    .map((row) => ({ ...row, claims: failed.get(row.taskId) ?? [] }))
    .filter((row) => row.rounds > 0 || row.claims.length > 0)
    .sort((left, right) => right.rounds - left.rounds || right.at - left.at);
  return {
    tickets: rows.length,
    reworked: rows.filter((row) => row.rounds > 0).length,
    rounds,
    meanRounds: rows.length ? Math.round((rounds / rows.length) * 100) / 100 : null,
    list: list.slice(0, LISTED),
  };
}

/** Real work only, like the scorecard: tickets of a regression round have their own view. */
export async function loadRework(env: Env, tenantId: string, days = 30): Promise<Rework> {
  const span = Math.min(Math.max(Math.round(days) || 30, 1), 365);
  const { results } = await env.DB.prepare(
    `SELECT t.id, t.title, t.project_id, t.status, COALESCE(SUM(r.rework), 0) AS rounds, MAX(r.updated_at) AS at
       FROM workflow_runs r
       JOIN tasks t ON t.tenant_id = r.tenant_id AND t.id = r.task_id
      WHERE r.tenant_id = ? AND r.kind IN ${DELIVERY_FLOWS_SQL} AND t.eval_round_id IS NULL
      GROUP BY t.id, t.title, t.project_id, t.status
     HAVING MAX(r.updated_at) > unixepoch() - ? * 86400
      ORDER BY MAX(r.updated_at) DESC LIMIT 2000`,
  ).bind(tenantId, span).all<{ id: string; title: string; project_id: string | null; status: string; rounds: number; at: number }>();
  const failed = new Map<string, TicketRework["claims"]>();
  for (const [taskId, claims] of await claimsByTask(env.DB, tenantId)) {
    const met = claims.filter((claim) => claim.failures > 0).map(({ key, failures, state }) => ({ key, failures, state }));
    if (met.length) failed.set(taskId, met);
  }
  return rework(
    results.map((row) => ({ taskId: row.id, title: row.title, projectId: row.project_id, status: row.status, rounds: Number(row.rounds), at: Number(row.at) })),
    failed,
  );
}
