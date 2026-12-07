import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { withinHours } from "../usage/plan-gate.ts";
import { planPolicy } from "../usage/plan-policy.ts";
import { ROUNDS_SPENT } from "../workflow/delivery.ts";
import { TICKET_FLOWS_SQL } from "../workflow/flows.ts";
import { type AutopilotMove, decide, FAILURES_PER_DAY, MOVES_PER_DAY, OWNER_GRACE_SECONDS } from "./autopilot-plan.ts";
import { isWaitCode, type WaitCode } from "./reason.ts";
import { situationOf } from "./situation.ts";
import { requestWake } from "./wake.ts";

/**
 * The autopilot (ADR 0067): the motor behind the situation. After every event that ends a flow (wake.ts) and with every
 * tick of the host's clock (every five minutes on Cloudflare, the safety net) it takes, per project where Ugur switched it on, the first next step the platform may take in his place
 * and runs it through the same functions his click runs. One step per project and tick, under a lease, written to a
 * ledger. Circuit breakers pause a project after repeated failures or too many steps in a day; Ugur resumes it by
 * switching it on again. The hard limits of ADR 0040 are untouched: the moves never merge, never release, never touch CI.
 */

export interface AutopilotSettings {
  projectId: string;
  enabled: boolean;
  graceMinutes: number;
  initiativesPerDay: number;
  pausedAt: number | null;
  pausedReason: string | null;
  lastNote: string | null;
  /** Why the last tick took no step, as a code (masterplan R3); null after a step. */
  lastReason: WaitCode | null;
  lastTickAt: number | null;
}

export interface AutopilotLogEntry {
  move: string;
  targetId: string | null;
  outcome: "done" | "failed";
  detail: string | null;
  at: number;
}

/** What a move did: done, or nothing to do here after all (the next candidate is tried); `code` says what it waits for. */
export type MoveResult = { done: true; detail: string; move?: string } | { done: false; detail: string; code?: WaitCode };

/** The engine's functions the moves call; the default wires the real ones, a test passes its own. */
export interface AutopilotMoves {
  run(env: Env, caller: Caller, projectId: string, move: AutopilotMove): Promise<MoveResult>;
}

const LEASE_SECONDS = 180;
const DAY = 86_400;

interface Row {
  tenant_id: string;
  project_id: string;
  enabled: number;
  grace_minutes: number;
  initiatives_per_day: number;
  paused_at: number | null;
  paused_reason: string | null;
  last_note: string | null;
  last_reason: string | null;
  last_tick_at: number | null;
}

const toSettings = (row: Row): AutopilotSettings => ({
  projectId: row.project_id,
  enabled: Number(row.enabled) === 1,
  graceMinutes: Number(row.grace_minutes),
  initiativesPerDay: Number(row.initiatives_per_day),
  pausedAt: row.paused_at === null ? null : Number(row.paused_at),
  pausedReason: row.paused_reason,
  lastNote: row.last_note,
  lastReason: isWaitCode(row.last_reason) ? row.last_reason : null,
  lastTickAt: row.last_tick_at === null ? null : Number(row.last_tick_at),
});

export const autopilotCaller = (tenantId: string): Caller => ({ actor: "autopilot", tenantId, scopes: ["github:write"], name: "Autopilot" });

export async function listAutopilot(env: Env, tenantId: string): Promise<AutopilotSettings[]> {
  const { results } = await env.DB.prepare(
    "SELECT tenant_id, project_id, enabled, grace_minutes, initiatives_per_day, paused_at, paused_reason, last_note, last_reason, last_tick_at FROM project_autopilot WHERE tenant_id = ? ORDER BY project_id",
  ).bind(tenantId).all<Row>();
  return results.map(toSettings);
}

export async function autopilotLog(env: Env, tenantId: string, projectId: string, limit = 20): Promise<AutopilotLogEntry[]> {
  const { results } = await env.DB.prepare("SELECT move, target_id, outcome, detail, created_at FROM autopilot_log WHERE tenant_id = ? AND project_id = ? ORDER BY id DESC LIMIT ?")
    .bind(tenantId, projectId, limit)
    .all<{ move: string; target_id: string | null; outcome: string; detail: string | null; created_at: number }>();
  return results.map((row) => ({ move: row.move, targetId: row.target_id, outcome: row.outcome === "done" ? "done" : "failed", detail: row.detail, at: Number(row.created_at) }));
}

/** Switch on or off, or change the grace period and the daily cap. Switching on clears a pause of the circuit breaker. */
export async function saveAutopilot(
  env: Env,
  tenantId: string,
  projectId: string,
  input: { enabled?: boolean; graceMinutes?: number; initiativesPerDay?: number },
  actor: string,
): Promise<AutopilotSettings> {
  await env.DB.prepare("INSERT OR IGNORE INTO project_autopilot (tenant_id, project_id, updated_by) VALUES (?, ?, ?)").bind(tenantId, projectId, actor).run();
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (input.enabled !== undefined) {
    sets.push("enabled = ?");
    binds.push(input.enabled ? 1 : 0);
    if (input.enabled) sets.push("paused_at = NULL", "paused_reason = NULL");
  }
  if (input.graceMinutes !== undefined) {
    sets.push("grace_minutes = ?");
    binds.push(input.graceMinutes);
  }
  if (input.initiativesPerDay !== undefined) {
    sets.push("initiatives_per_day = ?");
    binds.push(input.initiativesPerDay);
  }
  sets.push("updated_by = ?", "updated_at = unixepoch()");
  await env.DB.prepare(`UPDATE project_autopilot SET ${sets.join(", ")} WHERE tenant_id = ? AND project_id = ?`).bind(...binds, actor, tenantId, projectId).run();
  const row = await env.DB.prepare(
    "SELECT tenant_id, project_id, enabled, grace_minutes, initiatives_per_day, paused_at, paused_reason, last_note, last_reason, last_tick_at FROM project_autopilot WHERE tenant_id = ? AND project_id = ?",
  ).bind(tenantId, projectId).first<Row>();
  // Switched on: the first step follows this request, not the next tick of the clock (wake.ts).
  if (input.enabled) requestWake(tenantId, projectId);
  return toSettings(row!);
}

async function record(env: Env, tenantId: string, projectId: string, move: string, targetId: string | null, outcome: "done" | "failed", detail: string): Promise<void> {
  await env.DB.prepare("INSERT INTO autopilot_log (tenant_id, project_id, move, target_id, outcome, detail) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(tenantId, projectId, move, targetId, outcome, detail.slice(0, 1_000))
    .run();
}

const targetOf = (move: AutopilotMove): string | null =>
  "initiativeId" in move ? move.initiativeId : "sprintId" in move ? move.sprintId : "taskId" in move ? move.taskId : null;

export interface TickResult {
  projectId: string;
  move: string | null;
  outcome: "done" | "failed" | "waiting" | "paused" | "busy";
  detail: string;
  /** Why it waits, as a code; absent when it took a step, failed or another tick held the project. */
  reason?: WaitCode;
}

/**
 * One tick for every enabled project of every tenant, or of one tenant and project (the manual "run now"). Never
 * throws: a failure is a ledger row and counts towards the circuit breaker.
 */
export async function runAutopilot(env: Env, options: { tenantId?: string; projectId?: string; now?: number; moves?: AutopilotMoves } = {}): Promise<TickResult[]> {
  const now = Math.floor((options.now ?? Date.now()) / 1000);
  const { results } = await env.DB.prepare(
    `SELECT a.tenant_id, a.project_id, a.enabled, a.grace_minutes, a.initiatives_per_day, a.paused_at, a.paused_reason, a.last_note, a.last_reason, a.last_tick_at
       FROM project_autopilot a JOIN projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id AND p.status = 'active'
      WHERE a.enabled = 1 AND (? = '' OR a.tenant_id = ?) AND (? = '' OR a.project_id = ?) ORDER BY a.tenant_id, a.project_id`,
  ).bind(options.tenantId ?? "", options.tenantId ?? "", options.projectId ?? "", options.projectId ?? "").all<Row>();
  if (!results.length) return [];
  const moves = options.moves ?? (await import("./autopilot-moves.ts")).engineMoves;
  const out: TickResult[] = [];
  for (const tenantId of [...new Set(results.map((row) => row.tenant_id))]) {
    const rows = results.filter((row) => row.tenant_id === tenantId);
    const [situation, policy] = await Promise.all([situationOf(env, tenantId), planPolicy(env, tenantId)]);
    const hours = withinHours(policy, now * 1000).ok;
    for (const row of rows) {
      const settings = toSettings(row);
      const project = situation.projects.find((entry) => entry.id === row.project_id);
      if (!project) continue;
      if (settings.pausedAt !== null) {
        out.push({ projectId: row.project_id, move: null, outcome: "paused", detail: settings.pausedReason ?? "pausiert" });
        continue;
      }
      // No model or no access to the repository (structure plan S6): every step would fail, so none is taken and the
      // reason is the tick's verdict. It is not a failure and trips no circuit breaker.
      if (project.blocked) {
        await env.DB.prepare("UPDATE project_autopilot SET last_note = ?, last_reason = ?, last_tick_at = ? WHERE tenant_id = ? AND project_id = ?")
          .bind(project.blocked.text.slice(0, 500), project.blocked.code, now, tenantId, row.project_id).run();
        out.push({ projectId: row.project_id, move: null, outcome: "waiting", detail: project.blocked.text, reason: project.blocked.code });
        continue;
      }
      out.push(await tickProject(env, tenantId, settings, project.next, project.hasGoal, hours, now, moves));
    }
  }
  return out;
}

async function tickProject(
  env: Env,
  tenantId: string,
  settings: AutopilotSettings,
  steps: Parameters<typeof decide>[0],
  hasGoal: boolean,
  hours: boolean,
  now: number,
  moves: AutopilotMoves,
): Promise<TickResult> {
  const projectId = settings.projectId;
  const claimed = await env.DB.prepare("UPDATE project_autopilot SET lease_until = ? WHERE tenant_id = ? AND project_id = ? AND (lease_until IS NULL OR lease_until < ?)")
    .bind(now + LEASE_SECONDS, tenantId, projectId, now)
    .run();
  if (!claimed.meta.changes) return { projectId, move: null, outcome: "busy", detail: "Ein anderer Takt arbeitet gerade an diesem Projekt." };
  let result: TickResult;
  try {
    result = await act(env, tenantId, settings, steps, hasGoal, hours, now, moves);
  } finally {
    await env.DB.prepare("UPDATE project_autopilot SET lease_until = NULL, last_tick_at = ? WHERE tenant_id = ? AND project_id = ?").bind(now, tenantId, projectId).run();
  }
  await env.DB.prepare("UPDATE project_autopilot SET last_note = ?, last_reason = ? WHERE tenant_id = ? AND project_id = ?").bind(result.detail.slice(0, 500), result.reason ?? null, tenantId, projectId).run();
  return result;
}

async function act(
  env: Env,
  tenantId: string,
  settings: AutopilotSettings,
  steps: Parameters<typeof decide>[0],
  hasGoal: boolean,
  hours: boolean,
  now: number,
  moves: AutopilotMoves,
): Promise<TickResult> {
  const projectId = settings.projectId;
  const [ledger, questions, initiatives, stuck] = await Promise.all([
    env.DB.prepare("SELECT SUM(CASE WHEN outcome = 'failed' THEN 1 ELSE 0 END) AS failed, COUNT(*) AS n FROM autopilot_log WHERE tenant_id = ? AND project_id = ? AND created_at > ? AND move <> 'pause'")
      .bind(tenantId, projectId, now - DAY)
      .first<{ failed: number | null; n: number }>(),
    env.DB.prepare(
      `SELECT q.initiative_id, MIN(q.created_at) AS first FROM owner_questions q JOIN tasks t ON t.tenant_id = q.tenant_id AND t.id = q.initiative_id
        WHERE q.tenant_id = ? AND t.project_id = ? AND q.answer IS NULL GROUP BY q.initiative_id`,
    ).bind(tenantId, projectId).all<{ initiative_id: string; first: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM autopilot_log WHERE tenant_id = ? AND project_id = ? AND move = 'next_initiative' AND outcome = 'done' AND created_at > ?")
      .bind(tenantId, projectId, now - DAY)
      .first<{ n: number }>(),
    stuckTickets(env, tenantId, projectId),
  ]);

  // Circuit breakers: they pause the project, and Ugur sees why.
  const failed = Number(ledger?.failed ?? 0);
  const count = Number(ledger?.n ?? 0);
  const breaker = failed >= FAILURES_PER_DAY ? `${failed} Fehlschläge in 24 Stunden` : count >= MOVES_PER_DAY ? `${count} Schritte in 24 Stunden` : null;
  if (breaker) return pause(env, tenantId, projectId, `Autopilot angehalten: ${breaker}. Schalte ihn wieder ein, wenn die Ursache behoben ist.`);

  const decision = decide(steps, {
    now,
    questionAge: Object.fromEntries(questions.results.map((row) => [row.initiative_id, now - Number(row.first)])),
    graceSeconds: settings.graceMinutes * 60,
    withinHours: hours,
    hasGoal,
    initiativesToday: Number(initiatives?.n ?? 0),
    initiativesPerDay: settings.initiativesPerDay,
    stuck: Object.fromEntries(stuck.map((row) => [row.id, Math.max(0, now - row.since)])),
    ownerGraceSeconds: OWNER_GRACE_SECONDS,
  });

  const caller = autopilotCaller(tenantId);
  const skipped: { detail: string; code?: WaitCode }[] = [];
  for (const move of decision.moves) {
    let result: MoveResult;
    try {
      result = await moves.run(env, caller, projectId, move);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await record(env, tenantId, projectId, move.kind, targetOf(move), "failed", detail);
      await emit(env, { tenantId, projectId, type: "autopilot", data: { move: move.kind, outcome: "failed", detail } });
      return { projectId, move: move.kind, outcome: "failed", detail };
    }
    if (!result.done) {
      skipped.push({ detail: result.detail, code: result.code });
      continue;
    }
    const name = result.move ?? move.kind;
    await record(env, tenantId, projectId, name, targetOf(move), "done", result.detail);
    await emit(env, { tenantId, projectId, type: "autopilot", data: { move: name, outcome: "done", detail: result.detail } });
    return { projectId, move: name, outcome: "done", detail: result.detail };
  }
  // The first reason that held something back; a move that did not apply says its own. Without either there is nothing to do.
  if (decision.waiting !== null) return { projectId, move: null, outcome: "waiting", detail: decision.waiting, reason: decision.why ?? "owner" };
  const skip = skipped[0];
  if (skip) return { projectId, move: null, outcome: "waiting", detail: skip.detail, reason: skip.code ?? "next_step" };
  return { projectId, move: null, outcome: "waiting", detail: "Nichts zu tun: Es läuft, was laufen kann.", reason: "nothing" };
}

/**
 * Tickets of a project that wait for Ugur's decision, and since when: their flow waits for him (`waiting_owner`), or
 * they are blocked without a flow. A ticket whose flow awaits acceptance is a merge and not among them. A ticket that
 * spent its rounds (ROUNDS_SPENT, PL2) counts as waiting since 0: the autopilot hands it to the planner at once.
 */
async function stuckTickets(env: Env, tenantId: string, projectId: string): Promise<{ id: string; since: number }[]> {
  const { results } = await env.DB.prepare(
    `SELECT t.id, t.status, t.updated_at,
            (SELECT w.status FROM workflow_runs w WHERE w.tenant_id = t.tenant_id AND w.task_id = t.id AND w.kind IN ${TICKET_FLOWS_SQL}
               AND w.status IN ('running', 'waiting_owner', 'awaiting_acceptance') ORDER BY w.created_at DESC LIMIT 1) AS run_status,
            (SELECT w.updated_at FROM workflow_runs w WHERE w.tenant_id = t.tenant_id AND w.task_id = t.id AND w.kind IN ${TICKET_FLOWS_SQL}
               AND w.status IN ('running', 'waiting_owner', 'awaiting_acceptance') ORDER BY w.created_at DESC LIMIT 1) AS run_at,
            (SELECT w.note FROM workflow_runs w WHERE w.tenant_id = t.tenant_id AND w.task_id = t.id AND w.kind IN ${TICKET_FLOWS_SQL}
               AND w.status IN ('running', 'waiting_owner', 'awaiting_acceptance') ORDER BY w.created_at DESC LIMIT 1) AS run_note
       FROM tasks t
      WHERE t.tenant_id = ? AND t.project_id = ? AND t.kind IN ('task', 'story') AND t.status NOT IN ('done', 'backlog')
        AND (t.status = 'blocked' OR EXISTS (SELECT 1 FROM workflow_runs w WHERE w.tenant_id = t.tenant_id AND w.task_id = t.id AND w.status = 'waiting_owner'))
      LIMIT 50`,
  ).bind(tenantId, projectId).all<{ id: string; status: string; updated_at: number; run_status: string | null; run_at: number | null; run_note: string | null }>();
  return results.flatMap((row) => {
    if (row.run_status === "waiting_owner") return [{ id: row.id, since: row.run_note?.startsWith(ROUNDS_SPENT) ? 0 : Number(row.run_at ?? row.updated_at) }];
    if (row.run_status === null && row.status === "blocked") return [{ id: row.id, since: Number(row.updated_at) }];
    return [];
  });
}

async function pause(env: Env, tenantId: string, projectId: string, reason: string): Promise<TickResult> {
  await env.DB.prepare("UPDATE project_autopilot SET paused_at = unixepoch(), paused_reason = ? WHERE tenant_id = ? AND project_id = ?").bind(reason, tenantId, projectId).run();
  await record(env, tenantId, projectId, "pause", null, "done", reason);
  await emit(env, { tenantId, projectId, type: "autopilot", data: { move: "pause", outcome: "done", detail: reason } });
  return { projectId, move: "pause", outcome: "paused", detail: reason, reason: "autopilot_paused" };
}
