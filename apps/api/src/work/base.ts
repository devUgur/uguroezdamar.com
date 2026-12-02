import type { Env } from "../env.ts";

/**
 * Where a ticket's branch starts when that is not the head of the target branch: a task of the regression collection
 * always begins at the same commit (evaluation/regression.ts), so every round works on the same code. Null for every
 * ordinary ticket. Kept apart from the workflow engine, because the commit tool and the machines ask it too.
 */
export async function taskBaseSha(env: Env, tenantId: string, taskId: string | undefined | null): Promise<string | null> {
  if (!taskId) return null;
  const row = await env.DB.prepare("SELECT base_sha FROM tasks WHERE tenant_id = ? AND id = ?").bind(tenantId, taskId).first<{ base_sha: string | null }>();
  return row?.base_sha && /^[0-9a-f]{40}$/.test(row.base_sha) ? row.base_sha : null;
}

/** Whether the ticket belongs to a round of the regression collection: such a ticket is never merged. */
export async function isRegressionTask(env: Env, tenantId: string, taskId: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT eval_round_id FROM tasks WHERE tenant_id = ? AND id = ?").bind(tenantId, taskId).first<{ eval_round_id: string | null }>();
  return Boolean(row?.eval_round_id);
}
