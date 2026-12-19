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

/** What followed from one order, in numbers: enough for one line under the owner's message. */
export interface OrderBrief {
  id: number;
  ts: number;
  text: string;
  runs: number;
  tasks: number;
  pullRequests: number;
  costUsd: number;
}

/**
 * The orders of a conversation, oldest first, each with how much followed from it. Three grouped queries over the
 * conversation, not one per order: a chat with a hundred messages opens as fast as one with three.
 */
export async function ordersOfThread(env: Env, tenantId: string, threadId: string, limit = 300): Promise<OrderBrief[]> {
  const { results: orders } = await env.DB.prepare("SELECT id, ts, data FROM events WHERE tenant_id = ? AND thread_id = ? AND type = 'user_message' ORDER BY id DESC LIMIT ?")
    .bind(tenantId, threadId, limit).all<{ id: number; ts: number; data: string | null }>();
  if (!orders.length) return [];
  const [runs, tasks, pulls] = await Promise.all([
    env.DB.prepare(`SELECT x.order_id AS id, COUNT(*) AS n, SUM(x.cost_usd) AS usd FROM runs x JOIN events e ON e.id = x.order_id AND e.tenant_id = x.tenant_id WHERE x.tenant_id = ? AND e.thread_id = ? AND e.type = 'user_message' GROUP BY x.order_id`).bind(tenantId, threadId).all<{ id: number; n: number; usd: number | null }>(),
    env.DB.prepare(`SELECT x.order_id AS id, COUNT(*) AS n FROM tasks x JOIN events e ON e.id = x.order_id AND e.tenant_id = x.tenant_id WHERE x.tenant_id = ? AND e.thread_id = ? AND e.type = 'user_message' GROUP BY x.order_id`).bind(tenantId, threadId).all<{ id: number; n: number }>(),
    env.DB.prepare(
      `SELECT x.order_id AS id, COUNT(DISTINCT l.project_id || '#' || l.ref) AS n FROM tasks x
         JOIN work_links l ON l.tenant_id = x.tenant_id AND l.task_id = x.id AND l.kind = 'pull_request'
         JOIN events e ON e.id = x.order_id AND e.tenant_id = x.tenant_id WHERE x.tenant_id = ? AND e.thread_id = ? AND e.type = 'user_message' GROUP BY x.order_id`,
    ).bind(tenantId, threadId).all<{ id: number; n: number }>(),
  ]);
  const by = <R extends { id: number }>(rows: R[]) => new Map(rows.map((row) => [Number(row.id), row]));
  const [ran, made, opened] = [by(runs.results ?? []), by(tasks.results ?? []), by(pulls.results ?? [])];
  return orders.reverse().map((order) => {
    let text = "";
    try {
      text = String((JSON.parse(order.data ?? "{}") as { text?: unknown }).text ?? "");
    } catch {
      text = "";
    }
    const id = Number(order.id);
    return { id, ts: Number(order.ts), text, runs: Number(ran.get(id)?.n ?? 0), tasks: Number(made.get(id)?.n ?? 0), pullRequests: Number(opened.get(id)?.n ?? 0), costUsd: Number(ran.get(id)?.usd ?? 0) };
  });
}

/** What the conversation shows of an order: its id for the trail, and the numbers. */
export type OrderMark = Omit<OrderBrief, "ts" | "text">;

/**
 * The stored conversation with each of the owner's messages tied to its order. Matched by text, newest first, each
 * order once (as origin.ts does for answers). Only an order that became work is marked: a ticket, or more runs than
 * the one that answered. A plain question and its answer stay without a line.
 */
export function withOrders<M extends { role: string; content: string | null }>(messages: readonly M[], orders: readonly OrderBrief[]): (M & { order?: OrderMark })[] {
  const open = [...orders];
  const out: (M & { order?: OrderMark })[] = [...messages];
  for (let index = out.length - 1; index >= 0; index -= 1) {
    const message = out[index]!;
    const text = message.role === "user" ? message.content?.trim() : "";
    if (!text) continue;
    for (let at = open.length - 1; at >= 0; at -= 1) {
      const order = open[at]!;
      if (order.text.trim() !== text) continue;
      open.splice(at, 1);
      if (order.tasks > 0 || order.runs > 1) out[index] = { ...message, order: { id: order.id, runs: order.runs, tasks: order.tasks, pullRequests: order.pullRequests, costUsd: order.costUsd } };
      break;
    }
  }
  return out;
}
