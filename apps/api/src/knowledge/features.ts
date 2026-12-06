import type { Env } from "../env.ts";

/**
 * Switches per project for the building blocks of the search (knowledge plan W2, ADR 0069). A block stays only while
 * the measurement carries it, so each can be turned off without a deploy. Kept in KV: read on every search, changed
 * by the owner a few times a year.
 *
 * - rerank: the cross-encoder orders the fused candidates anew. Costs a fraction of a cent per search; a round
 *   measures with and without it at once, so it starts switched on.
 * - context: a cheap model writes one or two sentences per chunk while indexing. Costs model calls for every
 *   changed chunk and needs a full indexing run, so it starts switched off and the owner turns it on after the
 *   baseline is measured.
 */
export interface KnowledgeFeatures {
  rerank: boolean;
  context: boolean;
}

export const DEFAULT_FEATURES: KnowledgeFeatures = { rerank: true, context: false };

const key = (tenantId: string, projectId: string) => `knowledge:features:${tenantId}:${projectId}`;

export async function knowledgeFeatures(env: Env, tenantId: string, projectId: string): Promise<KnowledgeFeatures> {
  try {
    const raw = await env.CONFIG?.get(key(tenantId, projectId));
    const stored = raw ? (JSON.parse(raw) as Partial<KnowledgeFeatures>) : {};
    return {
      rerank: typeof stored.rerank === "boolean" ? stored.rerank : DEFAULT_FEATURES.rerank,
      context: typeof stored.context === "boolean" ? stored.context : DEFAULT_FEATURES.context,
    };
  } catch {
    // No KV (tests, a host without it) or a broken value: the defaults.
    return { ...DEFAULT_FEATURES };
  }
}

/** Changes what is given and keeps the rest. */
export async function setKnowledgeFeatures(env: Env, tenantId: string, projectId: string, change: Partial<KnowledgeFeatures>): Promise<KnowledgeFeatures> {
  const current = await knowledgeFeatures(env, tenantId, projectId);
  const next: KnowledgeFeatures = {
    rerank: typeof change.rerank === "boolean" ? change.rerank : current.rerank,
    context: typeof change.context === "boolean" ? change.context : current.context,
  };
  await env.CONFIG.put(key(tenantId, projectId), JSON.stringify(next));
  return next;
}
