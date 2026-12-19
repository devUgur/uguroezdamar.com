import { linkOrder } from "./order.ts";
import { AGENTS } from "../agents/registry.ts";
import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { markOrdered } from "../policy/mandate.ts";
import { threadObjectName } from "../tenancy.ts";
import { startDelivery, WorkflowError } from "../workflow/engine.ts";
import { type DelegationRow, reportTaken, roleName } from "./delegation-report.ts";
import { createInitiative } from "./initiatives.ts";
import { duplicateNote } from "./similar.ts";
import { createTask, loadTask, startTaskReview } from "./tasks.ts";
import { transitionTask } from "./transition.ts";

/**
 * `delegate` (orchestration plan O2, decided 03.12.2026): every role can hand work on from a conversation, never from
 * a step of a flow, where the flow says who goes on. The product owner plans, the developer builds as a quick job or
 * a team ticket, the reviewer reviews; a role without a flow of its own gets the task as a conversation. The handover
 * needs no approval: what the work then does follows autonomy and policy as always. At most three levels, never to
 * oneself, never back to a role already in the chain.
 */
export const MAX_DEPTH = 3;
const BRIEF_CHARS = 4_000;
const TITLE_CHARS = 120;

export interface DelegateInput {
  role: string;
  task: string;
  /** A ticket of the project: for the developer (ready) or the reviewer (in review). */
  ticket?: string;
  /** For the developer: a small job alone, without review. */
  quick?: boolean;
  /** For the product owner: whether the Designer draws it first; left out, the intake decides, else the profile (O4). */
  design?: boolean;
  /** For the product owner: plan it even though open work of the project looks the same (work/similar.ts). */
  separate?: boolean;
}

export interface DelegateFrom {
  tenantId: string;
  agentId: string;
  threadId?: string;
  projectId: string;
  /** Set in a step of a flow: there is no delegating there. */
  taskId?: string;
  /** The handover carries the owner's order (ToolContext.ownerOrder): the ticket it builds is marked. */
  ownerOrder?: boolean;
  /** The order the handover follows from (work/order.ts, E12). */
  orderId?: number | null;
}

export type Delegated = { id: string; to: string; kind: DelegationRow["kind"]; threadId: string | null; taskId: string | null };

const title = (task: string) => {
  const line = task.split("\n").map((part) => part.trim()).find(Boolean) ?? task.trim();
  return line.length > TITLE_CHARS ? `${line.slice(0, TITLE_CHARS - 1)}…` : line;
};

/** Where the handover sits: one level below the conversation's own delegation, if it is one. */
async function placeOf(env: Env, from: DelegateFrom & { threadId: string }): Promise<{ depth: number; chain: string[] }> {
  const parent = await env.DB.prepare("SELECT depth, chain FROM delegations WHERE tenant_id = ? AND thread_id = ? ORDER BY created_at DESC LIMIT 1")
    .bind(from.tenantId, from.threadId)
    .first<{ depth: number; chain: string }>();
  let chain: string[] = [];
  try {
    chain = parent ? (JSON.parse(parent.chain) as string[]) : [];
  } catch {
    chain = [];
  }
  return { depth: (parent ? Number(parent.depth) : 0) + 1, chain: [...chain, from.agentId] };
}

/** Why this handover may not happen, or null. */
export function refusal(from: string, to: string, depth: number, chain: readonly string[]): string | null {
  if (to === from) return "Nicht an dich selbst: Mach es selbst oder gib es an eine andere Rolle.";
  if (depth > MAX_DEPTH) return `Höchstens ${MAX_DEPTH} Stufen: Diese Arbeit wurde schon weitergegeben. Mach sie selbst oder frag Ugur.`;
  if (chain.includes(to)) return `${roleName(to)} hat diese Arbeit schon weitergegeben; zurückgeben wäre eine Schleife. Mach sie selbst oder frag Ugur.`;
  return null;
}

async function startFlow(env: Env, caller: Caller, from: DelegateFrom, input: DelegateInput): Promise<{ kind: DelegationRow["kind"]; taskId: string; threadId: string | null; runId: string | null } | { error: string }> {
  if (input.role === "product-owner") {
    const repeats = input.separate ? null : await duplicateNote(env, from.tenantId, from.projectId, title(input.task), input.task);
    if (repeats) return { error: repeats };
    const created = await createInitiative(env, caller, { projectId: from.projectId, title: title(input.task), brief: input.task, design: input.design ?? null });
    if ("error" in created) return created;
    await linkOrder(env.DB, from.tenantId, created.initiativeId, from.orderId);
    const run = await env.DB.prepare("SELECT id FROM workflow_runs WHERE tenant_id = ? AND task_id = ? ORDER BY created_at DESC LIMIT 1").bind(from.tenantId, created.initiativeId).first<{ id: string }>();
    return { kind: "planning", taskId: created.initiativeId, threadId: null, runId: run?.id ?? null };
  }
  if (input.role === "reviewer") {
    const task = input.ticket ? await loadTask(env, from.tenantId, input.ticket) : null;
    if (!task || task.project_id !== from.projectId) return { error: "Der Reviewer braucht ein Ticket dieses Projekts (ticket)." };
    const response = await startTaskReview(env, caller, task);
    const body = (await response.json()) as { threadId?: string; error?: string };
    if (!response.ok || !body.threadId) return { error: body.error ?? "Die Prüfung konnte nicht starten." };
    return { kind: "review", taskId: task.id, threadId: body.threadId, runId: null };
  }
  // A role that builds (O3): an existing ready ticket, now its role's, or a new one from the task.
  let taskId = input.ticket ?? "";
  if (taskId) {
    const task = await loadTask(env, from.tenantId, taskId);
    if (!task || task.project_id !== from.projectId) return { error: "Ticket nicht gefunden in diesem Projekt." };
    await env.DB.prepare("UPDATE tasks SET role = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?").bind(input.role, from.tenantId, taskId).run();
  } else {
    const created = await createTask(env, caller, { projectId: from.projectId, title: title(input.task), description: input.task, role: input.role });
    if ("error" in created) return created;
    taskId = created.task.id;
    await transitionTask(env, { tenantId: from.tenantId, taskId, from: ["backlog"], to: "ready", source: "workflow", actor: caller.actor, reason: "Weitergabe" });
  }
  const kind = input.quick ? "quick" : "delivery";
  // A ticket that is built on the owner's word works at "max" (ADR 0073), marked before it starts so that its first
  // step is already placed and decided at that level. Planning and reviews are not marked: a plan makes many tickets,
  // and each of those is started on its own.
  if (from.ownerOrder) await markOrdered(env.DB, from.tenantId, taskId);
  await linkOrder(env.DB, from.tenantId, taskId, from.orderId);
  try {
    const started = await startDelivery(env, caller, taskId, kind);
    return { kind, taskId, threadId: started.threadId, runId: started.workflowRunId };
  } catch (error) {
    if (error instanceof WorkflowError) return { error: error.message };
    throw error;
  }
}

/** A role without a flow of its own gets the task in a conversation of its own; its answer is reported back. */
async function startConversation(env: Env, from: DelegateFrom, input: DelegateInput): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO threads (id, tenant_id, agent_id, project_id, title, created_by) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, from.tenantId, input.role, from.projectId || null, title(input.task), `agent:${from.agentId}`)
    .run();
  await env.AGENTS.get(threadObjectName(from.tenantId, id)).chat({
    tenantId: from.tenantId,
    threadId: id,
    agentId: input.role,
    projectId: from.projectId,
    text: `${roleName(from.agentId)} → ${roleName(input.role)}: ${input.task}`,
  });
  return id;
}

export async function delegate(env: Env, from: DelegateFrom, input: DelegateInput): Promise<Delegated | { error: string }> {
  if (!from.threadId || from.taskId) return { error: "Weitergeben geht nur im Gespräch; in einem Ablauf bestimmt der Ablauf, wer weitermacht." };
  const task = input.task.trim().slice(0, BRIEF_CHARS);
  if (task.length < 10) return { error: "Beschreibe die Aufgabe in einem Satz (mindestens 10 Zeichen)." };
  if (!AGENTS[input.role]) return { error: `Die Rolle „${input.role}“ gibt es nicht.` };
  const active = await env.DB.prepare("SELECT 1 FROM agents WHERE id = ? AND active = 1").bind(input.role).first();
  if (!active) return { error: `${roleName(input.role)} ist nicht aktiv.` };
  // DevOps builds with a ticket or as a quick job (O3); without either it gets a conversation, like a question.
  const flow = ["product-owner", "developer", "reviewer"].includes(input.role) || (input.role === "devops" && Boolean(input.ticket || input.quick));
  if (flow && !from.projectId) return { error: `${roleName(input.role)} arbeitet in einem Projekt; dieses Gespräch hat keins.` };
  const origin = { ...from, threadId: from.threadId };
  const { depth, chain } = await placeOf(env, origin);
  const refused = refusal(from.agentId, input.role, depth, chain);
  if (refused) return { error: refused };

  const caller: Caller = { actor: `agent:${from.agentId}`, tenantId: from.tenantId, scopes: [] };
  const brief = { ...input, task };
  const started = flow ? await startFlow(env, caller, from, brief) : { kind: "conversation" as const, taskId: null, threadId: await startConversation(env, from, brief), runId: null };
  if ("error" in started) return started;

  const row: DelegationRow = {
    id: crypto.randomUUID(),
    tenant_id: from.tenantId,
    project_id: from.projectId || null,
    from_thread: from.threadId,
    from_agent: from.agentId,
    to_agent: input.role,
    kind: started.kind,
    brief: task,
    thread_id: started.threadId,
    task_id: started.taskId,
    workflow_run_id: started.runId,
    status: "running",
    last_moment: null,
  };
  await env.DB.prepare(
    `INSERT INTO delegations (id, tenant_id, project_id, from_thread, from_agent, to_agent, kind, brief, thread_id, task_id, workflow_run_id, depth, chain)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(row.id, row.tenant_id, row.project_id, row.from_thread, row.from_agent, row.to_agent, row.kind, row.brief, row.thread_id, row.task_id, row.workflow_run_id, depth, JSON.stringify(chain)).run();
  // In the world the figure walks over; in both conversations the handover is said.
  const handoff = { phase: "delegation", from: from.agentId, to: input.role, brief: title(task), delegationId: row.id };
  await emit(env, { tenantId: from.tenantId, agentId: from.agentId, threadId: from.threadId, projectId: from.projectId || undefined, ...(row.task_id ? { taskId: row.task_id } : {}), type: "agent_handoff", data: handoff });
  const waits = row.kind !== "conversation" && row.kind !== "review" && !started.threadId;
  await reportTaken(env, row, waits);
  return { id: row.id, to: input.role, kind: row.kind, threadId: row.thread_id, taskId: row.task_id };
}
