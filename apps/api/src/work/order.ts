import type { Env } from "../env.ts";
import type { SqlPort } from "../platform/ports.ts";

/**
 * The trail of one order (efficiency plan E12). An order is the event of a message the owner wrote into a
 * conversation; its id travels on: the run that answers it, the tickets that run creates or starts, the tickets a plan
 * makes below them (work/tasks.ts, createTask inherits from the parent) and every run on those tickets. Workflows and
 * pull requests hang on their ticket.
 */

/** Ties a ticket to the order it came from. The first order stays: a ticket started again later keeps its origin. */
export async function linkOrder(db: SqlPort, tenantId: string, taskId: string, orderId: number | null | undefined): Promise<void> {
  if (!orderId) return;
  await db.prepare("UPDATE tasks SET order_id = ? WHERE tenant_id = ? AND id = ? AND order_id IS NULL").bind(orderId, tenantId, taskId).run();
}

export interface OrderTrail {
  order: { id: number; ts: number; text: string; threadId: string | null; agentId: string | null };
  runs: { id: string; agentId: string; kind: string; status: string; taskId: string | null; steps: number; tokensIn: number; tokensOut: number; costUsd: number; startedAt: number; endedAt: number | null }[];
  tasks: { id: string; key: string | null; kind: string; title: string; status: string; parentId: string | null }[];
  workflows: { id: string; taskId: string; kind: string; status: string; step: string; note: string | null }[];
  pullRequests: { taskId: string; projectId: string; number: number; state: string | null; title: string | null; url: string | null }[];
  totals: { runs: number; tokensIn: number; tokensOut: number; costUsd: number };
}

const LIMIT = 500;

/** Everything that followed from one order; null when the id is no message of the owner in this tenant. */
export async function orderTrail(env: Env, tenantId: string, orderId: number): Promise<OrderTrail | null> {
  const order = await env.DB.prepare("SELECT id, ts, data, thread_id, agent_id FROM events WHERE id = ? AND tenant_id = ? AND type = 'user_message'")
    .bind(orderId, tenantId).first<{ id: number; ts: number; data: string | null; thread_id: string | null; agent_id: string | null }>();
  if (!order) return null;
  const [runs, tasks, workflows, pulls] = await Promise.all([
    env.DB.prepare(`SELECT id, agent_id, kind, status, task_id, steps, tokens_in, tokens_out, cost_usd, started_at, ended_at FROM runs WHERE tenant_id = ? AND order_id = ? ORDER BY started_at LIMIT ${LIMIT}`)
      .bind(tenantId, orderId).all<{ id: string; agent_id: string; kind: string; status: string; task_id: string | null; steps: number; tokens_in: number; tokens_out: number; cost_usd: number; started_at: number; ended_at: number | null }>(),
    env.DB.prepare(
      `SELECT t.id, t.kind, t.title, t.status, t.parent_id, t.number, p.key AS project_key FROM tasks t
         LEFT JOIN projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id
        WHERE t.tenant_id = ? AND t.order_id = ? ORDER BY t.created_at LIMIT ${LIMIT}`,
    ).bind(tenantId, orderId).all<{ id: string; kind: string; title: string; status: string; parent_id: string | null; number: number | null; project_key: string | null }>(),
    env.DB.prepare(
      `SELECT w.id, w.task_id, w.kind, w.status, w.step, w.note FROM tasks t
         JOIN workflow_runs w ON w.tenant_id = t.tenant_id AND w.task_id = t.id
        WHERE t.tenant_id = ? AND t.order_id = ? ORDER BY w.created_at LIMIT ${LIMIT}`,
    ).bind(tenantId, orderId).all<{ id: string; task_id: string; kind: string; status: string; step: string; note: string | null }>(),
    env.DB.prepare(
      `SELECT l.task_id, l.project_id, l.ref, r.state, r.title, r.url FROM tasks t
         JOIN work_links l ON l.tenant_id = t.tenant_id AND l.task_id = t.id AND l.kind = 'pull_request'
         LEFT JOIN pull_requests r ON r.tenant_id = l.tenant_id AND r.project_id = l.project_id AND r.number = CAST(l.ref AS INTEGER)
        WHERE t.tenant_id = ? AND t.order_id = ? LIMIT ${LIMIT}`,
    ).bind(tenantId, orderId).all<{ task_id: string; project_id: string; ref: string; state: string | null; title: string | null; url: string | null }>(),
  ]);
  let text = "";
  try {
    text = String((JSON.parse(order.data ?? "{}") as { text?: unknown }).text ?? "");
  } catch {
    text = "";
  }
  const ran = runs.results ?? [];
  const seen = new Set<string>();
  return {
    order: { id: order.id, ts: order.ts, text: text.slice(0, 2_000), threadId: order.thread_id, agentId: order.agent_id },
    runs: ran.map((run) => ({ id: run.id, agentId: run.agent_id, kind: run.kind, status: run.status, taskId: run.task_id, steps: run.steps, tokensIn: run.tokens_in, tokensOut: run.tokens_out, costUsd: run.cost_usd, startedAt: run.started_at, endedAt: run.ended_at })),
    tasks: (tasks.results ?? []).map((task) => ({ id: task.id, key: task.project_key && task.number ? `${task.project_key}-${task.number}` : null, kind: task.kind, title: task.title, status: task.status, parentId: task.parent_id })),
    workflows: (workflows.results ?? []).map((flow) => ({ id: flow.id, taskId: flow.task_id, kind: flow.kind, status: flow.status, step: flow.step, note: flow.note })),
    pullRequests: (pulls.results ?? [])
      .filter((pull) => !seen.has(`${pull.project_id}#${pull.ref}`) && Boolean(seen.add(`${pull.project_id}#${pull.ref}`)))
      .map((pull) => ({ taskId: pull.task_id, projectId: pull.project_id, number: Number(pull.ref), state: pull.state, title: pull.title, url: pull.url })),
    totals: { runs: ran.length, tokensIn: ran.reduce((sum, run) => sum + run.tokens_in, 0), tokensOut: ran.reduce((sum, run) => sum + run.tokens_out, 0), costUsd: ran.reduce((sum, run) => sum + run.cost_usd, 0) },
  };
}
