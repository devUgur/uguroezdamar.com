import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { searchDetailed } from "../knowledge/store.ts";
import { type KnowledgeFeatures, knowledgeFeatures, setKnowledgeFeatures } from "../knowledge/features.ts";
import { indexerStub, indexRef } from "../knowledge/routes.ts";
import { inChunks, placeholdersFor } from "../platform/limits.ts";

/**
 * W1 of the knowledge plan (docs/product/knowledge-plan.md, ADR 0069): a measure of whether the search finds what the
 * agents need, before anything about the search changes.
 *
 * - A **case** is a question with the sources the search must find. The owner writes it, or it is proposed from a
 *   real run: a `knowledge_search` after which the agent still read files with `repo_read_file`. Proposals count
 *   only once the owner confirmed them.
 * - A **round** asks the search every confirmed case of a project once, as `knowledge_search` asks it, and keeps
 *   Recall@8 (share of expected sources among the first eight hits) and MRR (1 / rank of the first right hit).
 *   No model judges; the only cost is one embedding per question.
 *
 * W2 adds switches per project for the reranker and the context per chunk (knowledge/features.ts). A round keeps
 * the switches it ran with and, with the reranker on, also what the fused order alone found, so one round shows
 * whether the reranker helps.
 */
export const MAX_CASES = 80;
export const TOP_K = 8;
const MAX_SOURCES = 8;
const PROJECT = /^[a-z0-9-]{1,60}$/;
const UUID = /^[0-9a-f-]{36}$/;
/** How far back a scan looks for proposals: the maintenance run each day, the owner's click a month. */
export const DAILY_SCAN_MS = 2 * 86_400_000;
export const OWNER_SCAN_MS = 30 * 86_400_000;
const SCAN_ROWS = 5_000;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function body(request: Request): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** A source as the index names it: a path becomes `file:<path>`, `task:<id>` stays. Null for what can be no source. */
export function normalizeSource(value: string): string | null {
  const raw = value.trim().replace(/^file:/, "").replace(/^\.?\/+/, "");
  if (!raw || raw.length > 300 || /[\p{C}]/u.test(raw)) return null;
  if (/^task:[0-9a-f-]{36}$/.test(raw)) return raw;
  if (raw.includes("..")) return null;
  return `file:${raw}`;
}

export function normalizeSources(values: unknown): string[] {
  const list = Array.isArray(values) ? values : typeof values === "string" ? values.split(/[\n,]+/) : [];
  return [...new Set(list.filter((value): value is string => typeof value === "string").map(normalizeSource).filter((value): value is string => Boolean(value)))].slice(0, MAX_SOURCES);
}

// Scoring ----------------------------------------------------------------------------------------------------------

export interface CaseScore {
  caseId: string;
  question: string;
  /** Share of the expected sources among the first eight hits. */
  recall: number;
  /** Rank (1-based) of the first hit from an expected source; null if none came. */
  rank: number | null;
  found: string[];
  missed: string[];
  ms: number;
  vectors: boolean;
  /** With the reranker on: recall and rank of the fused order before it (W2). */
  fusedRecall?: number;
  fusedRank?: number | null;
}

/** Scores one answer of the search: the sources of its hits in rank order against the expected ones. */
export function scoreHits(expected: readonly string[], hitSources: readonly string[], k = TOP_K): Pick<CaseScore, "recall" | "rank" | "found" | "missed"> {
  const top = hitSources.slice(0, k);
  const wanted = new Set(expected);
  const index = top.findIndex((source) => wanted.has(source));
  const found = expected.filter((source) => top.includes(source));
  return { recall: expected.length ? found.length / expected.length : 0, rank: index === -1 ? null : index + 1, found, missed: expected.filter((source) => !top.includes(source)) };
}

const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

/** Recall@8 and MRR over the cases of a round; null without cases. */
export function summarize(scores: readonly CaseScore[]): { recallAt8: number | null; mrr: number | null; meanMs: number | null } {
  if (!scores.length) return { recallAt8: null, mrr: null, meanMs: null };
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    recallAt8: round4(mean(scores.map((score) => score.recall))),
    mrr: round4(mean(scores.map((score) => (score.rank ? 1 / score.rank : 0)))),
    meanMs: Math.round(mean(scores.map((score) => score.ms))),
  };
}

/** Recall@8 and MRR of the fused order alone, where a round measured it. */
export function summarizeFused(scores: readonly CaseScore[]): { recallAt8: number | null; mrr: number | null } {
  const fused = scores.filter((score) => score.fusedRecall !== undefined);
  if (!fused.length || fused.length !== scores.length) return { recallAt8: null, mrr: null };
  const { recallAt8, mrr } = summarize(fused.map((score) => ({ ...score, recall: score.fusedRecall ?? 0, rank: score.fusedRank ?? null })));
  return { recallAt8, mrr };
}

// Proposals from real runs -----------------------------------------------------------------------------------------

export interface ToolCallRow {
  tenant_id: string;
  project_id: string;
  run_id: string;
  tool: string;
  args_preview: string | null;
}

/** One string argument from a shortened argument preview: the preview may be cut off, so no JSON.parse of the whole. */
export function argument(preview: string | null, name: string): string | null {
  const match = preview?.match(new RegExp(`"${name}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
  if (!match) return null;
  try {
    return (JSON.parse(`"${match[1]}"`) as string).trim() || null;
  } catch {
    return null;
  }
}

export interface Proposal {
  tenantId: string;
  projectId: string;
  runId: string;
  question: string;
  expected: string[];
}

/**
 * What real runs propose: each `knowledge_search` whose run then read files with `repo_read_file` (before its next
 * search) proposes its question with those files. Rows must come ordered by run and call.
 */
export function proposalsFrom(rows: readonly ToolCallRow[]): Proposal[] {
  const proposals = new Map<string, Proposal>();
  let open: Proposal | null = null;
  const close = () => {
    if (open?.expected.length) {
      const key = `${open.tenantId}|${open.projectId}|${open.question}`;
      if (!proposals.has(key)) proposals.set(key, open);
    }
    open = null;
  };
  for (const row of rows) {
    if (open && open.runId !== row.run_id) close();
    if (row.tool === "knowledge_search") {
      close();
      const question = argument(row.args_preview, "query")?.slice(0, 300);
      if (question) open = { tenantId: row.tenant_id, projectId: row.project_id, runId: row.run_id, question, expected: [] };
    } else if (row.tool === "repo_read_file" && open) {
      const path = argument(row.args_preview, "path");
      const source = path ? normalizeSource(path) : null;
      if (source && !open.expected.includes(source) && open.expected.length < MAX_SOURCES) open.expected.push(source);
    }
  }
  close();
  return [...proposals.values()];
}

/**
 * Reads recent tool calls and keeps what they propose; a question already known (or rejected) stays as it is. Only
 * calls that worked count: a read of a path the agent guessed wrong is no source the search should have found.
 */
export async function proposeFromRuns(env: Env, options: { sinceMs: number; tenantId?: string; projectId?: string }): Promise<number> {
  const scope = [options.tenantId ? " AND tenant_id = ?" : "", options.projectId ? " AND project_id = ?" : ""].join("");
  const { results } = await env.DB.prepare(
    `SELECT tenant_id, project_id, run_id, tool, args_preview FROM tool_calls
      WHERE tool IN ('knowledge_search', 'repo_read_file') AND ok = 1 AND ts >= ? AND run_id IS NOT NULL AND project_id IS NOT NULL${scope}
      ORDER BY run_id, id LIMIT ${SCAN_ROWS}`,
  ).bind(Date.now() - options.sinceMs, ...(options.tenantId ? [options.tenantId] : []), ...(options.projectId ? [options.projectId] : [])).all<ToolCallRow>();
  const proposals = proposalsFrom(results);
  if (!proposals.length) return 0;
  const counts = new Map<string, number>();
  let added = 0;
  for (const proposal of proposals) {
    const key = `${proposal.tenantId}|${proposal.projectId}`;
    if (!counts.has(key)) {
      const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM retrieval_cases WHERE tenant_id = ? AND project_id = ? AND status <> 'rejected'").bind(proposal.tenantId, proposal.projectId).first<{ n: number }>();
      counts.set(key, Number(row?.n ?? 0));
    }
    if ((counts.get(key) ?? 0) >= MAX_CASES) continue;
    const inserted = await env.DB.prepare(
      `INSERT INTO retrieval_cases (id, tenant_id, project_id, question, expected, status, origin, source_run_id, created_by) VALUES (?, ?, ?, ?, ?, 'proposed', 'run', ?, 'platform')
       ON CONFLICT (tenant_id, project_id, question) DO NOTHING`,
    ).bind(crypto.randomUUID(), proposal.tenantId, proposal.projectId, proposal.question, JSON.stringify(proposal.expected), proposal.runId).run();
    if (inserted.meta.changes) {
      added += 1;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return added;
}

/** Once a day from the maintenance run; never fails its caller. */
export async function proposeDaily(env: Env): Promise<number> {
  const day = new Date().toISOString().slice(0, 10);
  try {
    if ((await env.CONFIG.get("retrieval:proposed")) === day) return 0;
    const added = await proposeFromRuns(env, { sinceMs: DAILY_SCAN_MS });
    await env.CONFIG.put("retrieval:proposed", day);
    return added;
  } catch (error) {
    console.error("[retrieval] proposals not read", error instanceof Error ? error.message : error);
    return 0;
  }
}

// Cases and rounds -------------------------------------------------------------------------------------------------

export interface RetrievalCase {
  id: string;
  projectId: string;
  question: string;
  expected: { source: string; indexed: boolean }[];
  status: "proposed" | "confirmed" | "rejected";
  origin: "owner" | "run";
  sourceRunId: string | null;
  createdAt: number;
}

interface CaseRow {
  id: string;
  project_id: string;
  question: string;
  expected: string;
  status: RetrievalCase["status"];
  origin: RetrievalCase["origin"];
  source_run_id: string | null;
  created_at: number;
}

const sourcesOf = (row: { expected: string }): string[] => {
  try {
    return normalizeSources(JSON.parse(row.expected));
  } catch {
    return [];
  }
};

/** Which of these sources the project's index holds: an expected source outside the index can never be found. */
async function indexed(env: Env, tenantId: string, projectId: string, sources: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (const part of inChunks([...new Set(sources)])) {
    const { results } = await env.DB.prepare(`SELECT source FROM knowledge_sources WHERE tenant_id = ? AND project_id = ? AND source IN (${placeholdersFor(part)})`)
      .bind(tenantId, projectId, ...part).all<{ source: string }>();
    for (const row of results) found.add(row.source);
  }
  return found;
}

export async function listCases(env: Env, tenantId: string, projectId?: string): Promise<RetrievalCase[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, project_id, question, expected, status, origin, source_run_id, created_at FROM retrieval_cases WHERE tenant_id = ?${projectId ? " AND project_id = ?" : ""} AND status <> 'rejected'
      ORDER BY CASE status WHEN 'proposed' THEN 0 ELSE 1 END, created_at DESC LIMIT 400`,
  ).bind(tenantId, ...(projectId ? [projectId] : [])).all<CaseRow>();
  const byProject = new Map<string, string[]>();
  for (const row of results) byProject.set(row.project_id, [...(byProject.get(row.project_id) ?? []), ...sourcesOf(row)]);
  const known = new Map<string, Set<string>>();
  for (const [project, sources] of byProject) known.set(project, await indexed(env, tenantId, project, sources));
  return results.map((row) => ({
    id: row.id, projectId: row.project_id, question: row.question, status: row.status, origin: row.origin, sourceRunId: row.source_run_id, createdAt: Number(row.created_at),
    expected: sourcesOf(row).map((source) => ({ source, indexed: known.get(row.project_id)?.has(source) ?? false })),
  }));
}

export interface RetrievalRound {
  id: string;
  projectId: string;
  label: string;
  cases: number;
  recallAt8: number | null;
  mrr: number | null;
  meanMs: number | null;
  withVectors: number;
  /** The switches the round ran with (W2); empty for rounds before them. */
  features: Partial<KnowledgeFeatures>;
  /** With the reranker on: the same measures for the fused order alone. */
  recallFused: number | null;
  mrrFused: number | null;
  results: CaseScore[];
  createdAt: number;
}

export async function listRounds(env: Env, tenantId: string, projectId?: string): Promise<RetrievalRound[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, project_id, label, cases, recall_at_8, mrr, mean_ms, with_vectors, features, recall_fused, mrr_fused, results, created_at FROM retrieval_rounds WHERE tenant_id = ?${projectId ? " AND project_id = ?" : ""} ORDER BY created_at DESC LIMIT 12`,
  ).bind(tenantId, ...(projectId ? [projectId] : [])).all<{
    id: string; project_id: string; label: string; cases: number; recall_at_8: number | null; mrr: number | null; mean_ms: number | null; with_vectors: number;
    features: string | null; recall_fused: number | null; mrr_fused: number | null; results: string; created_at: number;
  }>();
  const number = (value: number | null) => (value === null ? null : Number(value));
  return results.map((row) => {
    let scores: CaseScore[] = [];
    let features: Partial<KnowledgeFeatures> = {};
    try {
      scores = JSON.parse(row.results) as CaseScore[];
      features = JSON.parse(row.features || "{}") as Partial<KnowledgeFeatures>;
    } catch {
      // A round whose details did not survive still shows its numbers.
    }
    return {
      id: row.id, projectId: row.project_id, label: row.label, cases: Number(row.cases), recallAt8: row.recall_at_8 === null ? null : Number(row.recall_at_8), mrr: row.mrr === null ? null : Number(row.mrr),
      meanMs: row.mean_ms === null ? null : Number(row.mean_ms), withVectors: Number(row.with_vectors), features, recallFused: number(row.recall_fused), mrrFused: number(row.mrr_fused),
      results: scores, createdAt: Number(row.created_at),
    };
  });
}

const activeProject = (env: Env, tenantId: string, projectId: string) =>
  PROJECT.test(projectId) ? env.DB.prepare("SELECT id FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(tenantId, projectId).first<{ id: string }>() : Promise.resolve(null);

/** Asks the search every confirmed case of the project once, in order, and keeps the result. */
export async function runRound(env: Env, caller: Caller, input: Record<string, unknown>): Promise<{ round: RetrievalRound } | { error: string; status: number }> {
  const projectId = text(input.projectId, 60);
  if (!(await activeProject(env, caller.tenantId, projectId))) return { error: "Projekt nicht gefunden oder nicht aktiv.", status: 404 };
  const label = text(input.label, 40) || new Date().toISOString().slice(0, 16).replace("T", " ");
  const { results: cases } = await env.DB.prepare("SELECT id, question, expected FROM retrieval_cases WHERE tenant_id = ? AND project_id = ? AND status = 'confirmed' ORDER BY created_at, id LIMIT ?")
    .bind(caller.tenantId, projectId, MAX_CASES).all<{ id: string; question: string; expected: string }>();
  const measurable = cases.map((entry) => ({ ...entry, sources: sourcesOf(entry) })).filter((entry) => entry.sources.length);
  if (!measurable.length) return { error: "Keine bestätigte Frage mit erwarteten Quellen in diesem Projekt.", status: 400 };
  // Exactly as knowledge_search asks: with the project's switches, the reranker's fused order kept for comparison.
  const features = await knowledgeFeatures(env, caller.tenantId, projectId);
  const scores: CaseScore[] = [];
  for (const entry of measurable) {
    const started = Date.now();
    const result = await searchDetailed(env, caller.tenantId, projectId, entry.question, TOP_K, { rerank: features.rerank });
    const fused = result.reranked ? scoreHits(entry.sources, result.fused) : null;
    scores.push({
      caseId: entry.id, question: entry.question, ...scoreHits(entry.sources, result.hits.map((hit) => hit.source)), ms: Date.now() - started, vectors: result.hits.some((hit) => hit.via.includes("vector")),
      ...(fused ? { fusedRecall: fused.recall, fusedRank: fused.rank } : {}),
    });
  }
  const summary = summarize(scores);
  const fusedSummary = summarizeFused(scores);
  const id = crypto.randomUUID();
  const withVectors = scores.filter((score) => score.vectors).length;
  await env.DB.prepare(
    "INSERT INTO retrieval_rounds (id, tenant_id, project_id, label, cases, recall_at_8, mrr, mean_ms, with_vectors, features, recall_fused, mrr_fused, results, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(id, caller.tenantId, projectId, label, scores.length, summary.recallAt8, summary.mrr, summary.meanMs, withVectors, JSON.stringify(features), fusedSummary.recallAt8, fusedSummary.mrr, JSON.stringify(scores), caller.actor).run();
  return {
    round: { id, projectId, label, cases: scores.length, ...summary, withVectors, features, recallFused: fusedSummary.recallAt8, mrrFused: fusedSummary.mrr, results: scores, createdAt: Math.floor(Date.now() / 1000) },
  };
}

async function createCase(env: Env, caller: Caller, input: Record<string, unknown>): Promise<{ id: string } | { error: string; status: number }> {
  const projectId = text(input.projectId, 60);
  if (!(await activeProject(env, caller.tenantId, projectId))) return { error: "Projekt nicht gefunden oder nicht aktiv.", status: 404 };
  const question = text(input.question, 300);
  const expected = normalizeSources(input.expected);
  if (!question) return { error: "Die Frage fehlt.", status: 400 };
  if (!expected.length) return { error: "Nenne mindestens eine Quelle, die gefunden werden muss (Pfad oder task:<id>).", status: 400 };
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM retrieval_cases WHERE tenant_id = ? AND project_id = ? AND status <> 'rejected'").bind(caller.tenantId, projectId).first<{ n: number }>();
  if (Number(count?.n ?? 0) >= MAX_CASES) return { error: `Höchstens ${MAX_CASES} Fragen je Projekt; entferne zuerst eine.`, status: 400 };
  const id = crypto.randomUUID();
  if (input.propose === true) {
    // A proposal written for the owner to check (e.g. a starting set): it counts once he confirms it, and it never
    // overwrites a question that already exists, confirmed or rejected.
    const inserted = await env.DB.prepare(
      `INSERT INTO retrieval_cases (id, tenant_id, project_id, question, expected, status, origin, created_by) VALUES (?, ?, ?, ?, ?, 'proposed', 'owner', ?)
       ON CONFLICT (tenant_id, project_id, question) DO NOTHING`,
    ).bind(id, caller.tenantId, projectId, question, JSON.stringify(expected), caller.actor).run();
    if (!inserted.meta.changes) return { error: "Diese Frage gibt es in dem Projekt schon.", status: 409 };
    return { id };
  }
  // The owner's own question counts at once; one he rejected before comes back confirmed.
  await env.DB.prepare(
    `INSERT INTO retrieval_cases (id, tenant_id, project_id, question, expected, status, origin, created_by, decided_at) VALUES (?, ?, ?, ?, ?, 'confirmed', 'owner', ?, unixepoch())
     ON CONFLICT (tenant_id, project_id, question) DO UPDATE SET expected = excluded.expected, status = 'confirmed', decided_at = unixepoch()`,
  ).bind(id, caller.tenantId, projectId, question, JSON.stringify(expected), caller.actor).run();
  const row = await env.DB.prepare("SELECT id FROM retrieval_cases WHERE tenant_id = ? AND project_id = ? AND question = ?").bind(caller.tenantId, projectId, question).first<{ id: string }>();
  return { id: row?.id ?? id };
}

async function changeCase(env: Env, caller: Caller, caseId: string, input: Record<string, unknown>): Promise<Response> {
  const status = input.status === "confirmed" || input.status === "rejected" ? input.status : null;
  const expected = input.expected === undefined ? null : normalizeSources(input.expected);
  if (expected && !expected.length) return json({ error: "Mindestens eine Quelle bleibt; sonst die Frage verwerfen." }, 400);
  if (!status && !expected) return json({ error: "Nichts zu ändern." }, 400);
  // Only what is given changes; built here, so no database has to guess the type of an empty parameter.
  const set = [...(status ? ["status = ?", "decided_at = unixepoch()"] : []), ...(expected ? ["expected = ?"] : [])];
  const values = [...(status ? [status] : []), ...(expected ? [JSON.stringify(expected)] : [])];
  const changed = await env.DB.prepare(`UPDATE retrieval_cases SET ${set.join(", ")} WHERE tenant_id = ? AND id = ?`).bind(...values, caller.tenantId, caseId).run();
  return changed.meta.changes ? json({ ok: true }) : json({ error: "Frage nicht gefunden." }, 404);
}

/** The switches of every active project, or of one. */
async function featuresOf(env: Env, tenantId: string, projectId?: string): Promise<Record<string, KnowledgeFeatures>> {
  const { results } = await env.DB.prepare(`SELECT id FROM projects WHERE tenant_id = ? AND status = 'active'${projectId ? " AND id = ?" : ""} ORDER BY name LIMIT 50`)
    .bind(tenantId, ...(projectId ? [projectId] : [])).all<{ id: string }>();
  return Object.fromEntries(await Promise.all(results.map(async (row) => [row.id, await knowledgeFeatures(env, tenantId, row.id)] as const)));
}

/**
 * Switches a building block of the search on or off. Context per chunk changes how every document is indexed, so
 * switching it starts an indexing run of the project: the owner's click is what starts such a full run.
 */
async function changeFeatures(env: Env, caller: Caller, input: Record<string, unknown>): Promise<{ features: KnowledgeFeatures; reindex: boolean } | { error: string; status: number }> {
  const projectId = text(input.projectId, 60);
  const project = PROJECT.test(projectId)
    ? await env.DB.prepare("SELECT id, repo, default_branch, write_mode FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, projectId)
        .first<{ id: string; repo: string | null; default_branch: string; write_mode: string }>()
    : null;
  if (!project) return { error: "Projekt nicht gefunden oder nicht aktiv.", status: 404 };
  const change: Partial<KnowledgeFeatures> = {};
  if (typeof input.rerank === "boolean") change.rerank = input.rerank;
  if (typeof input.context === "boolean") change.context = input.context;
  if (!Object.keys(change).length) return { error: "Nichts zu ändern.", status: 400 };
  const before = await knowledgeFeatures(env, caller.tenantId, projectId);
  const features = await setKnowledgeFeatures(env, caller.tenantId, projectId, change);
  const reindex = before.context !== features.context && Boolean(project.repo);
  if (reindex) await indexerStub(env, caller.tenantId, projectId).start({ tenantId: caller.tenantId, projectId, repo: project.repo!, ref: indexRef(project) });
  return { features, reindex };
}

/**
 * GET    /api/retrieval                  questions and the latest rounds (?project=)
 * POST   /api/retrieval/cases            a question of the owner ({ projectId, question, expected }), confirmed at once;
 *                                        with { propose: true } a proposal for him to check instead
 * PUT    /api/retrieval/cases/:id        confirm or reject a proposal, change its sources ({ status?, expected? })
 * DELETE /api/retrieval/cases/:id        remove a question; past rounds keep their results
 * POST   /api/retrieval/propose          read proposals from the runs of the last 30 days ({ projectId })
 * POST   /api/retrieval/rounds           measure the search now ({ projectId, label? })
 * PUT    /api/retrieval/features         switch reranker or context per chunk ({ projectId, rerank?, context? }, W2)
 * Everything but reading is the owner's: he decides what the search must find.
 */
export async function handleRetrieval(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (path !== "/api/retrieval" && !path.startsWith("/api/retrieval/")) return null;
  const method = request.method;
  if (path === "/api/retrieval" && method === "GET") {
    const project = new URL(request.url).searchParams.get("project") ?? undefined;
    const scope = project && PROJECT.test(project) ? project : undefined;
    const [cases, rounds, features] = await Promise.all([listCases(env, caller.tenantId, scope), listRounds(env, caller.tenantId, scope), featuresOf(env, caller.tenantId, scope)]);
    return json({ cases, rounds, features, limit: MAX_CASES, topK: TOP_K });
  }
  if (!caller.scopes.includes("organization:write")) return json({ error: "Nur der Owner pflegt die Abrufsammlung." }, 403);
  if (path === "/api/retrieval/cases" && method === "POST") {
    const created = await createCase(env, caller, await body(request));
    return "error" in created ? json({ error: created.error }, created.status) : json(created, 201);
  }
  const one = path.match(/^\/api\/retrieval\/cases\/([0-9a-f-]{36})$/);
  if (one && UUID.test(one[1] ?? "") && method === "PUT") return changeCase(env, caller, one[1]!, await body(request));
  if (one && method === "DELETE") {
    const removed = await env.DB.prepare("DELETE FROM retrieval_cases WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, one[1]).run();
    return removed.meta.changes ? json({ ok: true }) : json({ error: "Frage nicht gefunden." }, 404);
  }
  if (path === "/api/retrieval/propose" && method === "POST") {
    const projectId = text((await body(request)).projectId, 60);
    if (!(await activeProject(env, caller.tenantId, projectId))) return json({ error: "Projekt nicht gefunden oder nicht aktiv." }, 404);
    return json({ added: await proposeFromRuns(env, { sinceMs: OWNER_SCAN_MS, tenantId: caller.tenantId, projectId }) });
  }
  if (path === "/api/retrieval/features" && method === "PUT") {
    const changed = await changeFeatures(env, caller, await body(request));
    return "error" in changed ? json({ error: changed.error }, changed.status) : json(changed);
  }
  if (path === "/api/retrieval/rounds" && method === "POST") {
    const ran = await runRound(env, caller, await body(request));
    return "error" in ran ? json({ error: ran.error }, ran.status) : json(ran.round, 201);
  }
  return json({ error: "Nicht gefunden" }, 404);
}
