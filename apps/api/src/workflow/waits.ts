import type { Env } from "../env.ts";

/**
 * An implementation step that waits for a machine (ADR 0055). Its project is "local-only" or its ticket names a seat,
 * and that machine is offline, busy or not ready. The step is not started: it would have nobody working on it. Its run
 * stays `running` with the reason as its note, and this row keeps what the step needs to start once a machine is free.
 * The engine starts it again when a machine finishes a job or says it is ready, and by the host's clock (engine.ts).
 */
export class SeatWait extends Error {
  /** quota: a plan held back or a busy machine. connection: no machine can be reached (work/reason.ts). */
  constructor(message: string, readonly kind: WaitKind = "quota") {
    super(message);
  }
}

export type WaitKind = "quota" | "connection";

export interface WaitRow {
  tenant_id: string;
  run_id: string;
  step: string;
  note: string | null;
  attempt: number;
  branch: string | null;
  reason: string;
  cause: string | null;
  /** No earlier than this (unix seconds); null: as soon as the reason is gone. */
  not_before: number | null;
}

/** `notBefore` (ms): the step starts no earlier, whoever asks (busy models, models/port.ts). */
export async function parkStep(env: Env, tenantId: string, runId: string, wait: { step: string; note: string; attempt: number; branch?: string; reason: string; cause?: WaitKind; notBefore?: number }): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO workflow_waits (tenant_id, run_id, step, note, attempt, branch, reason, cause, not_before) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, run_id) DO UPDATE SET step = excluded.step, note = excluded.note, attempt = excluded.attempt, branch = excluded.branch, reason = excluded.reason, cause = excluded.cause, not_before = excluded.not_before`,
  ).bind(tenantId, runId, wait.step, wait.note || null, wait.attempt, wait.branch ?? null, wait.reason.slice(0, 500), wait.cause ?? "quota", wait.notBefore ? Math.ceil(wait.notBefore / 1000) : null).run();
}

/** Takes a waiting step out of the queue; false when someone else took it first, so it starts only once. */
export async function takeWait(env: Env, tenantId: string, runId: string): Promise<boolean> {
  const taken = await env.DB.prepare("DELETE FROM workflow_waits WHERE tenant_id = ? AND run_id = ?").bind(tenantId, runId).run();
  return Number(taken.meta.changes ?? 0) > 0;
}

/** The steps that wait, oldest first; without a tenant for all of them (the host's clock). */
export async function waitingSteps(env: Env, tenantId?: string): Promise<WaitRow[]> {
  const { results } = await env.DB.prepare(
    "/* tenant:platform */ SELECT tenant_id, run_id, step, note, attempt, branch, reason, cause, not_before FROM workflow_waits WHERE (? = '' OR tenant_id = ?) AND (not_before IS NULL OR not_before <= unixepoch()) ORDER BY created_at, run_id LIMIT 20",
  ).bind(tenantId ?? "", tenantId ?? "").all<WaitRow>();
  return results;
}
