/**
 * Every change of a ticket's status goes through here (ADR 0062, N2). Before, the status was set in raw SQL in more
 * than twenty places; with Git as a third cause of changes (N5) that would be beyond oversight.
 *
 * A change names its source and is checked against what that source may do:
 * - owner: by hand on the board; the same moves as ever (TRANSITIONS).
 * - workflow: the platform's flows, and the owner's actions that start one (start, review, merge).
 * - git: commits, pull requests and CI, by the rules of trace/rules.ts (N5): start work, send it to review and back,
 *   finish it on a merge with green CI, and take it back on a revert. Never out of blocked, never into QA.
 *
 * The change and its line in task_transitions are one batch: the line is written from the rows the change is about to
 * touch, so it holds exactly the tickets that changed, also when one statement moves a whole sprint.
 */
import type { Env } from "../env.ts";
import type { SqlStatement } from "../platform/ports.ts";

export const TASK_STATUSES = ["backlog", "ready", "in_progress", "review", "qa", "blocked", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TransitionSource = "owner" | "workflow" | "git";

/** What the owner may move by hand on the board. Done goes back to the backlog only. */
export const TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  backlog: ["ready", "blocked"],
  ready: ["backlog", "blocked"],
  in_progress: ["ready", "review", "blocked"],
  review: ["in_progress", "blocked"],
  qa: ["in_progress", "done", "blocked"],
  blocked: ["backlog", "ready", "review"],
  done: ["backlog"],
};

/**
 * What the platform's flows do: start and hand back work, send it to review and QA, return it after QA, block it on a
 * failure, and finish it with a merge (or when a regression round closes). Back to the backlog from anywhere but done:
 * the autopilot lays a ticket aside that waited too long for Ugur, so its sprint can finish (R1, 06.12.2026).
 */
const WORKFLOW: Record<TaskStatus, readonly TaskStatus[]> = {
  backlog: ["ready", "done"],
  // Back to the backlog also when a flow is cancelled, or ended while its ticket still stood in QA (workflow/orphans.ts).
  ready: ["backlog", "in_progress", "done"],
  in_progress: ["ready", "review", "blocked", "done", "backlog"],
  review: ["in_progress", "qa", "blocked", "done", "backlog"],
  qa: ["review", "in_progress", "blocked", "done", "backlog"],
  blocked: ["in_progress", "done", "backlog"],
  done: [],
};

const GIT: Record<TaskStatus, readonly TaskStatus[]> = {
  backlog: ["in_progress", "done"],
  ready: ["in_progress", "done"],
  in_progress: ["review", "done"],
  review: ["in_progress", "done"],
  qa: ["done"],
  blocked: [],
  done: ["backlog"],
};

export const ALLOWED: Record<TransitionSource, Record<TaskStatus, readonly TaskStatus[]>> = { owner: TRANSITIONS, workflow: WORKFLOW, git: GIT };

export function allowed(source: TransitionSource, from: TaskStatus, to: TaskStatus): boolean {
  return ALLOWED[source][from].includes(to);
}

export interface Transition {
  tenantId: string;
  /** One ticket; or leave it out and name the tickets with `where`, e.g. all of a sprint. */
  taskId?: string;
  /** A further condition on the tickets, without WHERE, e.g. "sprint_id = ? AND kind IN ('story', 'task')". */
  where?: { sql: string; binds: unknown[] };
  /** The statuses a ticket must be in to change; "any" means every status the source may leave towards `to`. */
  from: readonly TaskStatus[] | "any";
  to: TaskStatus;
  source: TransitionSource;
  /** Who: the owner's address, an agent's id, or a GitHub login. */
  actor?: string | null;
  /** Why, in a few words, for the log. */
  reason?: string | null;
  /** What it rests on: a pull request, a commit, a review. */
  evidence?: string | null;
  /** Further columns set with the change, without SET, e.g. "output = ?". */
  set?: { sql: string; binds: unknown[] };
  /** For `done`: the note and who accepted; completed_at is set with it. */
  completion?: { note: string; by: string };
}

/** Thrown when code asks for a move its source may not make: a mistake in the code, never in the data. */
export class TransitionError extends Error {}

function fromStatuses(transition: Transition): TaskStatus[] {
  const { source, to } = transition;
  if (transition.from === "any") return TASK_STATUSES.filter((status) => status !== to && allowed(source, status, to));
  for (const status of transition.from) {
    if (status !== to && !allowed(source, status, to)) throw new TransitionError(`${source}: ${status} → ${to} ist kein erlaubter Übergang.`);
  }
  return transition.from.filter((status) => status !== to);
}

/**
 * The two statements of a change, for a batch of the caller's: the log line first, then the change. The change's
 * result (index 1) says how many tickets moved. A ticket already in `to` is left alone.
 */
export function transitionStatements(env: Env, transition: Transition): [SqlStatement, SqlStatement] {
  const from = fromStatuses(transition);
  if (!transition.taskId && !transition.where) throw new TransitionError("Ein Übergang braucht taskId oder where.");
  if (!from.length) throw new TransitionError(`${transition.source}: kein Ausgangsstatus führt nach ${transition.to}.`);
  // Both statements say tenant_id themselves, so the tenancy guard (tests/api-tenancy.test.ts) sees it.
  const conditions = [`status IN (${from.map(() => "?").join(", ")})`];
  const binds: unknown[] = [transition.tenantId, ...from];
  if (transition.taskId) {
    conditions.push("id = ?");
    binds.push(transition.taskId);
  }
  if (transition.where) {
    conditions.push(`(${transition.where.sql})`);
    binds.push(...transition.where.binds);
  }
  const where = conditions.join(" AND ");
  const sets = ["status = ?", "updated_at = unixepoch()"];
  const setBinds: unknown[] = [transition.to];
  if (transition.completion) {
    if (transition.to !== "done") throw new TransitionError("Eine Abnahme gibt es nur mit done.");
    sets.push("completion_note = ?", "completed_by = ?", "completed_at = unixepoch()");
    setBinds.push(transition.completion.note.slice(0, 2_000), transition.completion.by);
  }
  if (transition.set) {
    if (/\bstatus\s*=/.test(transition.set.sql)) throw new TransitionError("Der Status steht in to, nicht in set.");
    sets.push(transition.set.sql);
    setBinds.push(...transition.set.binds);
  }
  return [
    env.DB.prepare(
      `INSERT INTO task_transitions (tenant_id, task_id, from_status, to_status, source, actor, reason, evidence)
       SELECT tenant_id, id, status, ?, ?, ?, ?, ? FROM tasks WHERE tenant_id = ? AND ${where}`,
    ).bind(transition.to, transition.source, transition.actor ?? null, transition.reason?.slice(0, 300) ?? null, transition.evidence?.slice(0, 500) ?? null, ...binds),
    env.DB.prepare(`UPDATE tasks SET ${sets.join(", ")} WHERE tenant_id = ? AND ${where}`).bind(...setBinds, ...binds),
  ];
}

/** Changes the status and logs it; the number of tickets that moved (0: none was in a status it may leave). */
export async function transitionTask(env: Env, transition: Transition): Promise<number> {
  const [, changed] = await env.DB.batch(transitionStatements(env, transition));
  return changed?.meta.changes ?? 0;
}

/** The latest moves of a ticket, newest first, for the office and the data view. */
export async function transitionsOf(env: Env, tenantId: string, taskId: string, limit = 50): Promise<{ from: TaskStatus; to: TaskStatus; source: TransitionSource; actor: string | null; reason: string | null; evidence: string | null; at: number }[]> {
  const { results } = await env.DB.prepare(
    `SELECT from_status AS "from", to_status AS "to", source, actor, reason, evidence, at
       FROM task_transitions WHERE tenant_id = ? AND task_id = ? ORDER BY id DESC LIMIT ?`,
  ).bind(tenantId, taskId, Math.min(Math.max(limit, 1), 200)).all<{ from: TaskStatus; to: TaskStatus; source: TransitionSource; actor: string | null; reason: string | null; evidence: string | null; at: number }>();
  return results;
}
