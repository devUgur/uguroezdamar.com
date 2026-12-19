import type { Env } from "./env.ts";
import { threadObjectName } from "./tenancy.ts";

/**
 * How long the platform keeps what it logs (efficiency plan E19). Only the fine grain of a run goes: its thinking and
 * tool steps, its single calls, the model's side of a finished step's conversation. What was said, decided, delivered
 * and paid stays: messages of the owner and the agents, approvals, tickets and their history, runs with their sums,
 * the daily usage.
 *
 * The tables are walked by a cursor on their id, so every row is looked at once and no index is needed: a table whose
 * next row is young enough costs one row read. A row kept for its open ticket stays, the cursor does not come back.
 */
const DAY_MS = 86_400_000;

/** Steps of a run that only matter while somebody follows or examines it. */
export const TRACE_EVENTS = ["thinking", "model_result", "model_attempt", "models_busy", "stage_paused", "run_resumed", "tool_call", "tool_result", "coder_step", "git_updated", "node_online", "node_offline", "node_updated"] as const;

const openTicket = (task: string, tenant: string) => `NOT EXISTS (SELECT 1 FROM tasks t WHERE t.tenant_id = ${tenant} AND t.id = ${task} AND t.status <> 'done')`;

interface Rule {
  days: number;
  /** What goes, for people. */
  what: string;
  /** Further condition on the rows that go. */
  where: string;
}

/** Tables with a growing `id` and their time in `ts` (ms). */
const BY_ID: Readonly<Record<string, Rule>> = {
  events: { days: 90, what: "Zwischenschritte", where: `type IN (${TRACE_EVENTS.map((type) => `'${type}'`).join(", ")})` },
  // The branch of a ticket and its spent money are read from these while it is open (workflow/branch.ts, work/limits.ts).
  tool_calls: { days: 180, what: "alle", where: `(run_id IS NULL OR NOT EXISTS (SELECT 1 FROM runs r JOIN tasks t ON t.tenant_id = r.tenant_id AND t.id = r.task_id WHERE r.tenant_id = tool_calls.tenant_id AND r.id = tool_calls.run_id AND t.status <> 'done'))` },
  model_calls: { days: 180, what: "alle", where: `(task_id IS NULL OR ${openTicket("model_calls.task_id", "model_calls.tenant_id")})` },
  policy_decisions: { days: 365, what: "alle", where: "1 = 1" },
};
const STEP_THREADS: Omit<Rule, "where"> = { days: 180, what: "Gespräche beendeter Schritte" };

/** What the data page says about a table; null: its rows stay. */
export function keptFor(table: string): { days: number; what: string } | null {
  const rule = table === "thread_messages" ? STEP_THREADS : BY_ID[table];
  return rule ? { days: rule.days, what: rule.what } : null;
}

const WINDOW = 1_000;
/** Windows of one table per call: a large backlog is worked off over several quarters of an hour. */
const WINDOWS_PER_CALL = 5;
const THREADS_PER_CALL = 50;
const CURSOR = (table: string) => `retention:cursor:${table}`;
const DONE_MARK = "retention:day";

async function cursorOf(env: Env, table: string): Promise<number> {
  return Number(await env.CONFIG.get(CURSOR(table))) || 0;
}

/** One table; `more` when old rows are left for the next call. */
async function purgeTable(env: Env, table: string, rule: Rule, now: number): Promise<{ deleted: number; more: boolean }> {
  const cutoff = now - rule.days * DAY_MS;
  let cursor = await cursorOf(env, table);
  const from = cursor;
  let deleted = 0;
  let more = true;
  for (let turn = 0; turn < WINDOWS_PER_CALL; turn += 1) {
    const next = await env.DB.prepare(`/* tenant:platform */ SELECT ts FROM ${table} WHERE id > ? ORDER BY id LIMIT 1`).bind(cursor).first<{ ts: number }>();
    if (!next || Number(next.ts) >= cutoff) {
      more = false;
      break;
    }
    // Up to the first young row: ids grow with time, so everything before it is old.
    const { results } = await env.DB.prepare(`/* tenant:platform */ SELECT id, ts FROM ${table} WHERE id > ? ORDER BY id LIMIT ${WINDOW}`).bind(cursor).all<{ id: number; ts: number }>();
    const young = results.findIndex((row) => Number(row.ts) >= cutoff);
    const last = Number(results[young < 0 ? results.length - 1 : young - 1]!.id);
    const gone = await env.DB.prepare(`/* tenant:platform */ DELETE FROM ${table} WHERE id > ? AND id <= ? AND ${rule.where}`).bind(cursor, last).run();
    deleted += gone.meta.changes ?? 0;
    cursor = last;
  }
  if (cursor !== from) await env.CONFIG.put(CURSOR(table), String(cursor));
  return { deleted, more };
}

/**
 * The conversations of steps whose run ended: what the model saw, tool results included. What the step said stays in
 * the events. A conversation somebody wrote in since keeps everything.
 */
async function purgeStepThreads(env: Env, now: number): Promise<{ deleted: number; more: boolean }> {
  const cutoff = now - STEP_THREADS.days * DAY_MS;
  const from = await cursorOf(env, "thread_messages");
  const { results } = await env.DB.prepare(
    `/* tenant:platform */ SELECT s.rowid AS id, s.tenant_id, s.thread_id, s.started_at, r.status, r.updated_at FROM workflow_steps s
       JOIN workflow_runs r ON r.tenant_id = s.tenant_id AND r.id = s.run_id WHERE s.rowid > ? ORDER BY s.rowid LIMIT ${THREADS_PER_CALL}`,
  ).bind(from).all<{ id: number; tenant_id: string; thread_id: string; started_at: number; status: string; updated_at: number }>();
  let cursor = from;
  let deleted = 0;
  for (const step of results) {
    const ended = !["running", "waiting_owner", "awaiting_acceptance"].includes(step.status);
    if (Number(step.started_at) * 1000 >= cutoff || (ended && Number(step.updated_at) * 1000 >= cutoff)) break;
    if (ended) {
      const key = threadObjectName(step.tenant_id, step.thread_id);
      const gone = await env.DB.prepare(
        "DELETE FROM thread_messages WHERE tenant_id = ? AND thread_key = ? AND NOT EXISTS (SELECT 1 FROM thread_messages x WHERE x.tenant_id = ? AND x.thread_key = ? AND x.ts >= ?)",
      ).bind(step.tenant_id, key, step.tenant_id, key, cutoff).run();
      deleted += gone.meta.changes ?? 0;
    }
    cursor = Number(step.id);
  }
  if (cursor !== from) await env.CONFIG.put(CURSOR("thread_messages"), String(cursor));
  return { deleted, more: results.length === THREADS_PER_CALL && cursor === Number(results.at(-1)!.id) };
}

/** Once a day, from the maintenance; a day whose backlog is not worked off goes on at the next call. */
export async function purgeOldLogs(env: Env, now = Date.now()): Promise<number> {
  const day = new Date(now).toISOString().slice(0, 10);
  if ((await env.CONFIG.get(DONE_MARK)) === day) return 0;
  const parts = [];
  for (const [table, rule] of Object.entries(BY_ID)) parts.push(await purgeTable(env, table, rule, now));
  parts.push(await purgeStepThreads(env, now));
  if (!parts.some((part) => part.more)) await env.CONFIG.put(DONE_MARK, day);
  return parts.reduce((sum, part) => sum + part.deleted, 0);
}
