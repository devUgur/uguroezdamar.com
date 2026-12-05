import type { Env } from "../env.ts";

/**
 * Which model providers may see a project's content (ADR 0033).
 * - strict: only providers whose API terms exclude evaluating the content (Claude, OpenAI, Workers AI, Modal, …).
 * - open: every provider with a key, including those that may evaluate (DeepSeek, Kimi, Gemini Free, …).
 * Without an explicit choice a private repository is strict and a public one open.
 */
export const MODEL_POLICIES = ["strict", "open"] as const;
export type ModelPolicy = (typeof MODEL_POLICIES)[number];

export function effectivePolicy(row: { visibility: string | null; model_policy?: string | null }): ModelPolicy {
  if (row.model_policy === "strict" || row.model_policy === "open") return row.model_policy;
  return row.visibility === "public" ? "open" : "strict";
}

/**
 * True when any of these repositories must stay with providers that do not evaluate content: a registered project
 * with a strict policy, or a private repository that is no project of this tenant (nobody decided otherwise).
 */
export async function anyStrict(env: Env, tenantId: string, repos: string[]): Promise<boolean> {
  if (!repos.length) return false;
  const { results } = await env.DB.prepare("SELECT lower(repo) AS repo, visibility, model_policy FROM projects WHERE tenant_id = ? AND status = 'active' AND repo IS NOT NULL")
    .bind(tenantId)
    .all<{ repo: string; visibility: string; model_policy: string | null }>();
  const byRepo = new Map(results.map((row) => [row.repo, effectivePolicy(row)]));
  return repos.some((repo) => (byRepo.get(repo.toLowerCase()) ?? "strict") === "strict");
}

export async function setProjectPolicy(env: Env, tenantId: string, projectId: string, policy: ModelPolicy | null): Promise<boolean> {
  const result = await env.DB.prepare("UPDATE projects SET model_policy = ? WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(policy, tenantId, projectId).run();
  return (result.meta.changes ?? 0) > 0;
}

/**
 * Where a project's tickets are implemented (ADR 0055; office master plan, section 6).
 * - local-first: on one of the owner's machines when one is ready and free, otherwise in the cloud. The default.
 * - local-only: only on a machine; a ticket waits for one and says so. Nothing of it runs with an API model.
 * - cloud-only: never on a machine, neither tickets nor conversations.
 */
export const PLACEMENTS = ["local-first", "local-only", "cloud-only"] as const;
export type Placement = (typeof PLACEMENTS)[number];

export function effectivePlacement(value: string | null | undefined): Placement {
  return PLACEMENTS.includes(value as Placement) ? (value as Placement) : "local-first";
}

/** null returns to the default (local-first). */
export async function setProjectPlacement(env: Env, tenantId: string, projectId: string, placement: Placement | null): Promise<boolean> {
  const result = await env.DB.prepare("UPDATE projects SET placement = ? WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(placement, tenantId, projectId).run();
  return Number(result.meta.changes ?? 0) > 0;
}

/** The CLI that implements this project's tickets on the owner's machines (ADR 0052); null lets the platform choose. */
export async function setProjectCoder(env: Env, tenantId: string, projectId: string, coder: string | null): Promise<boolean> {
  const result = await env.DB.prepare("UPDATE projects SET coder = ? WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(coder, tenantId, projectId).run();
  return Number(result.meta.changes ?? 0) > 0;
}

/** A project's profile, stage and versioning (ADR 0058, B1); null where nobody decided yet. */
export async function projectProfile(env: Env, tenantId: string, projectId: string): Promise<{ profile: string | null; stage: string | null; versioning: string | null }> {
  const row = await env.DB.prepare("SELECT profile, stage, versioning FROM projects WHERE tenant_id = ? AND id = ?")
    .bind(tenantId, projectId)
    .first<{ profile: string | null; stage: string | null; versioning: string | null }>();
  return row ?? { profile: null, stage: null, versioning: null };
}

/** Sets the fields given; undefined keeps a field, null clears it. Values are checked by the caller. */
export async function setProjectProfile(env: Env, tenantId: string, projectId: string, change: { profile?: string | null; stage?: string | null; versioning?: string | null }): Promise<boolean> {
  const fields = (["profile", "stage", "versioning"] as const).filter((field) => change[field] !== undefined);
  if (!fields.length) return true;
  const result = await env.DB.prepare(`UPDATE projects SET ${fields.map((field) => `${field} = ?`).join(", ")} WHERE tenant_id = ? AND id = ? AND status = 'active'`)
    .bind(...fields.map((field) => change[field] ?? null), tenantId, projectId)
    .run();
  return Number(result.meta.changes ?? 0) > 0;
}
