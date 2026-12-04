import type { Env } from "../env.ts";
import { type Chunk, chunkId } from "./chunk.ts";
import { knowledgeFeatures } from "./features.ts";
import { decisionNotes } from "./graph.ts";

/**
 * The knowledge index of a project (plan stage 3): chunk text in D1 with a full-text index (BM25), vectors in
 * Vectorize. Search combines both (hybrid, reciprocal rank fusion), so it still works while embeddings are not
 * available, e.g. when the free Workers AI allocation is used up; missing vectors are added on the next indexing.
 * Since W2 (ADR 0069) a cross-encoder orders the fused candidates anew, and a chunk may carry a short context that
 * a cheap model wrote while indexing; both are switched per project (features.ts).
 */
export const EMBEDDING_MODEL = "@cf/baai/bge-m3";
export const RERANK_MODEL = "@cf/baai/bge-reranker-base";
const EMBED_BATCH = 50;
const RRF_K = 60;
/** Candidates from each of full text and vectors, and how many the reranker reads. */
export const CANDIDATES = 30;
/** The reranker reads about 512 tokens with the query; longer passages are cut for ranking, never for the answer. */
const RERANK_CHARS = 1_200;

export interface SearchHit {
  chunkId: string;
  source: string;
  heading: string | null;
  text: string;
  /** The reranker's score when it ordered the hits, else the fused rank score. */
  score: number;
  /** Which part of the search found it. */
  via: ("text" | "vector")[];
  /** What the graph knows about the source, e.g. that a newer ADR replaces this one. */
  notes?: string[];
}

export interface SearchResult {
  hits: SearchHit[];
  /** The sources in the fused order before reranking, as many as hits: what the search found without the reranker. */
  fused: string[];
  reranked: boolean;
}

/** The text a chunk is found by: its context first, if it has one. */
export const indexedText = (chunk: { text: string; context?: string | null }) => (chunk.context ? `${chunk.context}\n\n${chunk.text}` : chunk.text);

export async function embed(env: Env, texts: string[]): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let start = 0; start < texts.length; start += EMBED_BATCH) {
    const output = (await env.AI.run(EMBEDDING_MODEL, { text: texts.slice(start, start + EMBED_BATCH) })) as { data?: number[][] };
    if (!output.data?.length) throw new Error("Embedding ohne Ergebnis");
    vectors.push(...output.data);
  }
  return vectors;
}

/** Replaces all chunks of one source. Text and full-text index always; vectors only if embedding works. */
export async function replaceSource(env: Env, tenantId: string, projectId: string, source: string, version: string, chunks: Chunk[]): Promise<{ chunks: number; embedded: boolean }> {
  await removeSource(env, tenantId, projectId, source);
  const ids = await Promise.all(chunks.map((_, index) => chunkId(tenantId, projectId, source, index)));
  const statements = chunks.flatMap((chunk, index) => [
    env.DB.prepare("INSERT INTO knowledge_chunks (id, tenant_id, project_id, source, heading, text, context) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(ids[index], tenantId, projectId, source, chunk.heading, chunk.text, chunk.context || null),
    env.DB.prepare("INSERT INTO knowledge_fts (chunk_id, tenant_id, project_id, heading, text) VALUES (?, ?, ?, ?, ?)").bind(ids[index], tenantId, projectId, chunk.heading, indexedText(chunk)),
  ]);
  statements.push(
    env.DB.prepare(
      `INSERT INTO knowledge_sources (tenant_id, project_id, source, version, chunks) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, project_id, source) DO UPDATE SET version = excluded.version, chunks = excluded.chunks, indexed_at = unixepoch()`,
    ).bind(tenantId, projectId, source, version, chunks.length),
  );
  for (let start = 0; start < statements.length; start += 90) await env.DB.batch(statements.slice(start, start + 90));
  const embedded = await embedPending(env, tenantId, projectId, ids).then(() => true, (error: unknown) => {
    console.error("knowledge embedding failed", error instanceof Error ? error.message : error);
    return false;
  });
  return { chunks: chunks.length, embedded };
}

/** Embeds the given chunks (or every chunk of the project still without vector) and marks them. */
export async function embedPending(env: Env, tenantId: string, projectId: string, ids?: string[]): Promise<number> {
  type Row = { id: string; heading: string | null; text: string; context: string | null };
  const rows = ids?.length
    ? (await env.DB.prepare(`SELECT id, heading, text, context FROM knowledge_chunks WHERE tenant_id = ? AND project_id = ? AND embedded = 0 AND id IN (${ids.map(() => "?").join(",")})`)
        .bind(tenantId, projectId, ...ids)
        .all<Row>()).results
    : (await env.DB.prepare("SELECT id, heading, text, context FROM knowledge_chunks WHERE tenant_id = ? AND project_id = ? AND embedded = 0 LIMIT 200")
        .bind(tenantId, projectId)
        .all<Row>()).results;
  if (!rows.length) return 0;
  const vectors = await embed(env, rows.map((row) => `${row.heading ?? ""}\n${indexedText(row)}`));
  await env.KNOWLEDGE.upsert(rows.map((row, index) => ({ id: row.id, values: vectors[index] ?? [], metadata: { tenant: tenantId, project: projectId } })));
  await env.DB.batch(rows.map((row) => env.DB.prepare("UPDATE knowledge_chunks SET embedded = 1 WHERE tenant_id = ? AND id = ?").bind(tenantId, row.id)));
  return rows.length;
}

export async function removeSource(env: Env, tenantId: string, projectId: string, source: string): Promise<void> {
  const { results } = await env.DB.prepare("SELECT id FROM knowledge_chunks WHERE tenant_id = ? AND project_id = ? AND source = ?").bind(tenantId, projectId, source).all<{ id: string }>();
  if (results.length) await env.KNOWLEDGE.deleteByIds(results.map((row) => row.id)).catch((error: unknown) => console.error("knowledge vector delete failed", error));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM knowledge_fts WHERE tenant_id = ? AND project_id = ? AND chunk_id IN (SELECT id FROM knowledge_chunks WHERE tenant_id = ? AND project_id = ? AND source = ?)").bind(tenantId, projectId, tenantId, projectId, source),
    env.DB.prepare("DELETE FROM knowledge_chunks WHERE tenant_id = ? AND project_id = ? AND source = ?").bind(tenantId, projectId, source),
    env.DB.prepare("DELETE FROM knowledge_sources WHERE tenant_id = ? AND project_id = ? AND source = ?").bind(tenantId, projectId, source),
  ]);
}

/** Words of a query as an FTS5 expression: each term quoted (no operator injection), any term may match. */
export function ftsQuery(query: string): string | null {
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}_-]{2,}/gu) ?? [])].slice(0, 12);
  return terms.length ? terms.map((term) => `"${term.replace(/"/g, "")}"`).join(" OR ") : null;
}

/** The contexts a source's chunks have now, by heading and text: unchanged chunks keep theirs without a model call. */
export async function currentContexts(env: Env, tenantId: string, projectId: string, source: string): Promise<Map<string, string>> {
  const { results } = await env.DB.prepare("SELECT heading, text, context FROM knowledge_chunks WHERE tenant_id = ? AND project_id = ? AND source = ? AND context IS NOT NULL")
    .bind(tenantId, projectId, source)
    .all<{ heading: string | null; text: string; context: string }>();
  return new Map(results.map((row) => [contextKey(row), row.context]));
}

export const contextKey = (chunk: { heading: string | null; text: string }) => `${chunk.heading ?? ""}\u0000${chunk.text}`;

/** The search as agents use it: with the project's switches. */
export async function search(env: Env, tenantId: string, projectId: string, query: string, topK = 6): Promise<SearchHit[]> {
  const features = await knowledgeFeatures(env, tenantId, projectId);
  return (await searchDetailed(env, tenantId, projectId, query, topK, { rerank: features.rerank })).hits;
}

/**
 * Full text and vectors give CANDIDATES each, fused by reciprocal rank; the reranker orders the best CANDIDATES
 * anew. Should it fail, the fused order stays, as full text carries the search when vectors are missing.
 */
export async function searchDetailed(env: Env, tenantId: string, projectId: string, query: string, topK: number, options: { rerank: boolean }): Promise<SearchResult> {
  const limit = Math.min(Math.max(topK, 1), 12);
  const expression = ftsQuery(query);
  const [textHits, vectorHits] = await Promise.all([
    expression
      ? env.DB.prepare("SELECT chunk_id AS id FROM knowledge_fts WHERE knowledge_fts MATCH ? AND tenant_id = ? AND project_id = ? ORDER BY bm25(knowledge_fts) LIMIT ?")
          .bind(expression, tenantId, projectId, CANDIDATES)
          .all<{ id: string }>()
          .then((result) => result.results.map((row) => row.id))
      : Promise.resolve([] as string[]),
    embed(env, [query])
      .then(([vector]) => env.KNOWLEDGE.query(vector ?? [], { topK: CANDIDATES, filter: { tenant: tenantId, project: projectId } }))
      .then((result) => result.matches.map((match) => match.id))
      .catch(() => [] as string[]),
  ]);
  const fused = new Map<string, { score: number; via: Set<"text" | "vector"> }>();
  const add = (ids: string[], via: "text" | "vector") =>
    ids.forEach((id, rank) => {
      const entry = fused.get(id) ?? { score: 0, via: new Set() };
      entry.score += 1 / (RRF_K + rank + 1);
      entry.via.add(via);
      fused.set(id, entry);
    });
  add(textHits, "text");
  add(vectorHits, "vector");
  const candidates = [...fused.entries()].sort((a, b) => b[1].score - a[1].score).slice(0, options.rerank ? CANDIDATES : limit);
  if (!candidates.length) return { hits: [], fused: [], reranked: false };
  const { results } = await env.DB.prepare(`SELECT id, source, heading, text, context FROM knowledge_chunks WHERE tenant_id = ? AND project_id = ? AND id IN (${candidates.map(() => "?").join(",")})`)
    .bind(tenantId, projectId, ...candidates.map(([id]) => id))
    .all<{ id: string; source: string; heading: string | null; text: string; context: string | null }>();
  const byId = new Map(results.map((row) => [row.id, row]));
  const hits: SearchHit[] = candidates.flatMap(([id, entry]) => {
    const row = byId.get(id);
    return row ? [{ chunkId: id, source: row.source, heading: row.heading, text: row.text, score: entry.score, via: [...entry.via] }] : [];
  });
  const fusedOrder = hits.slice(0, limit).map((hit) => hit.source);
  const reordered = options.rerank && hits.length > 1 ? await rerank(env, query, hits, (hit) => byId.get(hit.chunkId)?.context ?? null) : null;
  const chosen = (reordered ?? hits).slice(0, limit);
  await annotate(env, tenantId, projectId, chosen);
  return { hits: chosen, fused: fusedOrder, reranked: reordered !== null };
}

/** The hits ordered by the cross-encoder, or null when it gave no usable answer. */
async function rerank(env: Env, query: string, hits: SearchHit[], context: (hit: SearchHit) => string | null): Promise<SearchHit[] | null> {
  try {
    const contexts = hits.map((hit) => ({ text: [hit.heading, context(hit), hit.text].filter(Boolean).join("\n").slice(0, RERANK_CHARS) }));
    const output = (await env.AI.run(RERANK_MODEL, { query: query.slice(0, 500), contexts })) as { response?: { id?: number; score?: number }[] };
    const scores = new Map<number, number>();
    for (const entry of output.response ?? []) if (typeof entry.id === "number" && typeof entry.score === "number" && hits[entry.id]) scores.set(entry.id, entry.score);
    if (!scores.size) return null;
    // A candidate the model left out keeps its place behind the scored ones.
    return hits
      .map((hit, index) => ({ hit, index, score: scores.get(index) }))
      .sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity) || a.index - b.index)
      .map(({ hit, score }) => (score === undefined ? hit : { ...hit, score }));
  } catch (error) {
    console.error("knowledge rerank failed", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Adds what the graph knows to the hits: a replaced ADR says by which. A failure leaves the hits as they are. */
async function annotate(env: Env, tenantId: string, projectId: string, hits: SearchHit[]): Promise<void> {
  const paths = [...new Set(hits.filter((hit) => hit.source.startsWith("file:")).map((hit) => hit.source.slice("file:".length)))];
  if (!paths.length) return;
  try {
    const notes = await decisionNotes(env.DB, tenantId, projectId, paths);
    for (const hit of hits) {
      const lines = notes.get(hit.source.slice("file:".length));
      if (lines?.length) hit.notes = lines;
    }
  } catch (error) {
    console.error("knowledge notes failed", error instanceof Error ? error.message : error);
  }
}

export async function knowledgeStatus(env: Env, tenantId: string, projectId: string) {
  const [sources, chunks] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n, MAX(indexed_at) AS last FROM knowledge_sources WHERE tenant_id = ? AND project_id = ?").bind(tenantId, projectId).first<{ n: number; last: number | null }>(),
    env.DB.prepare("SELECT COUNT(*) AS n, SUM(embedded) AS embedded FROM knowledge_chunks WHERE tenant_id = ? AND project_id = ?").bind(tenantId, projectId).first<{ n: number; embedded: number | null }>(),
  ]);
  return { sources: sources?.n ?? 0, lastIndexedAt: sources?.last ?? null, chunks: chunks?.n ?? 0, embedded: Number(chunks?.embedded ?? 0) };
}

// Working memory -------------------------------------------------------------------------------------------------

export const WORKING_MEMORY_CHARS = 4_000;

export async function readWorkingMemory(env: Env, tenantId: string, agentId: string, projectId: string): Promise<{ content: string; version: number; updatedAt: number } | null> {
  const row = await env.DB.prepare("SELECT content, version, updated_at FROM working_memory WHERE tenant_id = ? AND agent_id = ? AND project_id = ?")
    .bind(tenantId, agentId, projectId)
    .first<{ content: string; version: number; updated_at: number }>();
  return row ? { content: row.content, version: row.version, updatedAt: row.updated_at } : null;
}

/** How many versions of one memory are kept; older ones go when a new one is written. */
export const MEMORY_VERSIONS = 30;

/**
 * Replaces the memory and keeps the new version in its history. `by` says who wrote it: the agent itself (the
 * default) or the owner correcting it. The same text again is no new version.
 */
export async function writeWorkingMemory(env: Env, tenantId: string, agentId: string, projectId: string, content: string, by: string = agentId): Promise<number> {
  const text = content.trim().slice(0, WORKING_MEMORY_CHARS);
  const current = await readWorkingMemory(env, tenantId, agentId, projectId);
  if (current?.content === text) return text.length;
  const version = (current?.version ?? 0) + 1;
  await env.DB.batch([
    // A memory from before versions were kept: its text becomes the first kept version, so it can be gone back to.
    ...(current
      ? [env.DB.prepare(
          `INSERT INTO working_memory_versions (tenant_id, agent_id, project_id, version, content, written_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, agent_id, project_id, version) DO NOTHING`,
        ).bind(tenantId, agentId, projectId, current.version, current.content, agentId, current.updatedAt)]
      : []),
    env.DB.prepare(
      `INSERT INTO working_memory (tenant_id, agent_id, project_id, content, version) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, agent_id, project_id) DO UPDATE SET content = excluded.content, version = excluded.version, updated_at = unixepoch()`,
    ).bind(tenantId, agentId, projectId, text, version),
    env.DB.prepare(
      `INSERT INTO working_memory_versions (tenant_id, agent_id, project_id, version, content, written_by) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, agent_id, project_id, version) DO UPDATE SET content = excluded.content, written_by = excluded.written_by, created_at = unixepoch()`,
    ).bind(tenantId, agentId, projectId, version, text, by.slice(0, 200)),
    env.DB.prepare("DELETE FROM working_memory_versions WHERE tenant_id = ? AND agent_id = ? AND project_id = ? AND version <= ?").bind(tenantId, agentId, projectId, version - MEMORY_VERSIONS),
  ]);
  return text.length;
}

export interface MemoryVersion {
  version: number;
  content: string;
  writtenBy: string;
  createdAt: number;
}

/** The kept versions of one memory, newest first. A memory from before versions were kept has only its current text. */
export async function memoryVersions(env: Env, tenantId: string, agentId: string, projectId: string): Promise<MemoryVersion[]> {
  const { results } = await env.DB.prepare(
    "SELECT version, content, written_by, created_at FROM working_memory_versions WHERE tenant_id = ? AND agent_id = ? AND project_id = ? ORDER BY version DESC LIMIT ?",
  ).bind(tenantId, agentId, projectId, MEMORY_VERSIONS).all<{ version: number; content: string; written_by: string; created_at: number }>();
  return results.map((row) => ({ version: Number(row.version), content: row.content, writtenBy: row.written_by, createdAt: Number(row.created_at) }));
}
