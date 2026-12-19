import type { Env } from "./env.ts";
import { phaseOf } from "./office/activity.ts";
import { originOf } from "./origin.ts";
import { hubObjectName, officeObjectName } from "./tenancy.ts";

/** Everything an agent does becomes an event: the portal chat, the office view and cost reports read these. */
export type EventType =
  | "user_message"
  | "thinking"
  | "model_result"
  | "tool_call"
  | "tool_result"
  | "approval_requested"
  | "approval_decided"
  | "message"
  | "error"
  | "budget_blocked"
  /** A daily budget is spent: the run goes on with free models only (work/limits.ts, models/router.ts freeOnly). */
  | "budget_free"
  /** Every model that may answer is busy for the moment (models/port.ts, MODELS_BUSY): the run waits, no error. */
  | "models_busy"
  /** A model of the step did not answer; the router goes on with the next (models/router.ts, onAttempt). */
  | "model_attempt"
  /** A stage cut off by a restart was taken up again where it stopped (runtime/thread-runtime.ts, cutOff). */
  | "run_resumed"
  | "limits_changed"
  | "stage_paused"
  | "stopped"
  | "task_created"
  | "task_updated"
  | "task_review_started"
  | "task_review_completed"
  | "organization_updated"
  | "sprint_created"
  | "sprint_updated"
  | "github_issue_synced"
  | "github_issue_sync_failed"
  | "agent_handoff"
  | "project_policy_changed"
  | "project_changed"
  | "project_repositories_changed"
  /** A variable of the vault was set, removed or restored, or a project's groups changed (ADR 0065). Never a value. */
  | "project_variables_changed"
  | "project_binding_changed"
  | "project_profile_changed"
  | "project_key_changed"
  /** The Git mirror changed: a push, a pull request, a CI state or a catch-up (trace/, ADR 0062, N3). */
  | "git_updated"
  /** A dev environment stopped running or runs again (work/dev-health.ts, ADR 0072). */
  | "deployment_incident"
  /** A run of the project factory was planned, approved, moved a step or ended (factory/, ADR 0072). */
  | "factory_run"
  | "project_goal_approved"
  | "autopilot"
  /** Ugur approved an initiative's design; the platform opened its pull request (orchestration plan O4). */
  | "initiative_design_approved"
  | "policy_allowed"
  | "workflow_updated"
  | "workflow_handoff"
  | "workflow_step_timeout"
  | "workflow_step_lost"
  | "knowledge_indexed"
  /** The owner corrected an employee's memory, or added or removed a note of a project (knowledge/memory.ts). */
  | "memory_corrected"
  | "project_note_changed"
  /** The owner connected, changed or disconnected a tool server (mcp/servers.ts). */
  | "tool_server_changed"
  /** A round of the regression collection started or was closed (evaluation/regression.ts). */
  | "regression_round"
  | "node_pairing_created"
  | "node_registered"
  | "node_revoked"
  | "node_online"
  | "node_offline"
  /** What a machine says about itself changed: Docker started, a CLI signed in. */
  | "node_updated"

  | "sandbox_run"
  | "code_verified"
  | "local_implementation"
  /** A conversation answered on a machine (ADR 0055): started, progress, answered, failed, lost, or `cloud` with the reason. */
  | "local_ask"
  /** Where an implementation step runs when that is not the plain case: in the cloud with the reason, or waiting for a machine. */
  | "implementation_placed"
  /** One step of the coding CLI on a node: text, tool call, tool result, tokens (ADR 0049). */
  | "coder_step"
  | "preview_deployed"
  /** Ugur installed, switched or removed a skill (ADR 0068, skills/routes.ts). */
  | "skills_changed";

export interface AgentEvent {
  /** The tenant the event belongs to. Required: an event without it would silently land with the owner. */
  tenantId: string;
  agentId?: string;
  threadId?: string;
  taskId?: string;
  projectId?: string;
  /**
   * The seat whose developer this is about (`node:<id>`). Nobody has to pass it: emit() reads it from the conversation,
   * so the office knows which developer speaks without guessing. Not stored; missing means the cloud.
   */
  seatId?: string;
  /**
   * The run that writes this. For a `message` emit() stores who produced it under `data.by` (origin.ts): seat, program,
   * model and what the run had used. Not a column of its own; an answer without a run (a notice of the platform) has none.
   */
  runId?: string;
  type: EventType;
  data?: unknown;
  tokensIn?: number;
  tokensOut?: number;
  costUsd?: number;
}

export interface StoredEvent extends AgentEvent {
  id: number;
  ts: number;
}

interface EventRow {
  id: number;
  ts: number;
  agent_id: string | null;
  thread_id: string | null;
  task_id: string | null;
  project_id: string | null;
  type: EventType;
  data: string | null;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number;
}

/** Writes the event to D1, then pushes it to every open portal chat. */
/**
 * The events that can change what an agent does in the office (working, waiting, error, idle). Steps in between
 * (thinking, model and tool results, stage pauses) keep it working and need no call to the office's Durable Object.
 */
const ACTIVITY_EVENTS = new Set<string>(["user_message", "approval_requested", "approval_decided", "message", "stopped", "error", "budget_blocked", "models_busy", "run_resumed", "local_implementation"]);

export async function emit(env: Env, given: AgentEvent): Promise<StoredEvent> {
  const { runId, ...event } = given;
  // An answer carries its origin from the moment it is written. Never at the price of the answer itself.
  if (event.type === "message" && runId && event.data && typeof event.data === "object") {
    const by = await originOf(env, event.tenantId, runId).catch((error: unknown) => {
      console.error("origin of an answer not read", error instanceof Error ? error.message : error);
      return null;
    });
    if (by) event.data = { ...(event.data as Record<string, unknown>), by };
  }
  const row = await env.DB.prepare(
    `INSERT INTO events (tenant_id, agent_id, thread_id, task_id, project_id, type, data, tokens_in, tokens_out, cost_usd, run_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING id, ts, (SELECT sockets FROM live_presence WHERE hub = ?) AS listeners, (SELECT office FROM live_presence WHERE hub = ?) AS watchers,
       (SELECT seat_id FROM threads WHERE tenant_id = ? AND id = ?) AS seat`,
  )
    .bind(
      event.tenantId,
      event.agentId ?? null,
      event.threadId ?? null,
      event.taskId ?? null,
      event.projectId || null,
      event.type,
      event.data === undefined ? null : JSON.stringify(event.data),
      event.tokensIn ?? 0,
      event.tokensOut ?? 0,
      event.costUsd ?? 0,
      // The run that wrote the event (efficiency plan E12): a step's events are found without guessing by time.
      runId ?? null,
      hubObjectName(event.tenantId),
      hubObjectName(event.tenantId),
      event.tenantId,
      event.threadId ?? null,
    )
    .first<{ id: number; ts: number; listeners: number | null; watchers: number | null; seat: string | null }>();

  const seatId = event.seatId ?? row?.seat ?? undefined;
  const stored: StoredEvent = { ...event, ...(seatId ? { seatId } : {}), id: row?.id ?? 0, ts: row?.ts ?? Date.now() };
  // No office open: nothing to tell it. The next office page reads every agent's latest event from this table and
  // hands it to configure(), which takes any newer one (ADR 0025, Nachtrag 3).
  if (stored.agentId && stored.id && ACTIVITY_EVENTS.has(stored.type) && row?.watchers) {
    try {
      await env.OFFICE.get(officeObjectName(event.tenantId)).recordEvent({
        agentId: stored.agentId,
        type: stored.type,
        phase: phaseOf(stored.data),
        id: stored.id,
      });
    } catch (error) {
      console.error("office state update failed", error);
    }
  }
  // Nobody connected: the event is stored, a browser that connects later catches up from it.
  if (row?.listeners) try {
    await env.HUB.get(hubObjectName(event.tenantId)).broadcast(JSON.stringify({ type: "event", event: stored }));
  } catch (error) {
    console.error("live hub broadcast failed", error);
  }
  return stored;
}

export async function recentEvents(
  env: Env,
  options: { tenantId: string; sinceId?: number; beforeId?: number; agentId?: string; threadId?: string; seatId?: string; projectId?: string; agentsOnly?: boolean; limit?: number },
): Promise<StoredEvent[]> {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);
  const conditions: string[] = [];
  const params: (string | number)[] = [options.tenantId];
  if (options.sinceId) {
    conditions.push("id > ?");
    params.push(options.sinceId);
  }
  // Older pages of a long transcript (ADR 0049): the newest events before the given one.
  if (options.beforeId) {
    conditions.push("id < ?");
    params.push(options.beforeId);
  }
  if (options.agentId) {
    conditions.push("agent_id = ?");
    params.push(options.agentId);
  }
  if (options.threadId) {
    conditions.push("thread_id = ?");
    params.push(options.threadId);
  }
  // One project's work: what the office shows when a project is chosen. The company level asks without it.
  if (options.projectId) {
    conditions.push("project_id = ?");
    params.push(options.projectId);
  }
  // A seat's work: the runs on that machine and the conversations with its developer; the cloud has all the rest.
  if (options.seatId === "cloud") {
    conditions.push("agent_id = 'developer' AND thread_id NOT IN (SELECT thread_id FROM runs WHERE tenant_id = ? AND seat_id IS NOT NULL AND thread_id IS NOT NULL UNION SELECT id FROM threads WHERE tenant_id = ? AND seat_id IS NOT NULL)");
    params.push(options.tenantId, options.tenantId);
  } else if (options.seatId) {
    const seat = "SELECT thread_id FROM runs WHERE tenant_id = ? AND seat_id = ? UNION SELECT id AS thread_id FROM threads WHERE tenant_id = ? AND seat_id = ?";
    const of = [options.tenantId, options.seatId, options.tenantId, options.seatId];
    // Between the first and the last event of these conversations: a machine that has been quiet for long, or never
    // worked, does not make the query walk all events of the tenant.
    const edge = (order: "ASC" | "DESC") =>
      `(SELECT ${order === "ASC" ? "MIN" : "MAX"}((SELECT x.id FROM events x WHERE x.tenant_id = ? AND x.thread_id = s.thread_id ORDER BY x.id ${order} LIMIT 1)) FROM (${seat}) s)`;
    conditions.push(`thread_id IN (${seat})`, `id >= ${edge("ASC")}`, `id <= ${edge("DESC")}`);
    params.push(...of, options.tenantId, ...of, options.tenantId, ...of);
  }
  // The autopilot works for a project, not as an agent: its moves belong in the history all the same.
  if (options.agentsOnly) conditions.push("(agent_id IS NOT NULL OR type = 'autopilot')");
  const more = conditions.map((condition) => ` AND ${condition}`).join("");
  const { results } = await env.DB.prepare(`SELECT * FROM events WHERE tenant_id = ?${more} ORDER BY id DESC LIMIT ?`)
    .bind(...params, limit)
    .all<EventRow>();
  return results.reverse().map((row) => ({
    tenantId: options.tenantId,
    id: row.id,
    ts: row.ts,
    agentId: row.agent_id ?? undefined,
    threadId: row.thread_id ?? undefined,
    taskId: row.task_id ?? undefined,
    projectId: row.project_id ?? undefined,
    type: row.type,
    data: row.data ? (JSON.parse(row.data) as unknown) : undefined,
    tokensIn: row.tokens_in,
    tokensOut: row.tokens_out,
    costUsd: row.cost_usd,
  }));
}
