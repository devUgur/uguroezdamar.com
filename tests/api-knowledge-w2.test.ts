import { describe, expect, it } from "vitest";
// The API first, as the application loads it: the modules below are part of its import graph.
import { apiHarness } from "./_helpers/api-env.ts";
import type { Env } from "../apps/api/src/env.ts";
import { replaceSource, search, searchDetailed, RERANK_MODEL } from "../apps/api/src/knowledge/store.ts";
import { contextualize, parseContexts } from "../apps/api/src/knowledge/context.ts";
import { decisionEdges, implicitNode, loadProjectGraph, replaceDocumentEdges } from "../apps/api/src/knowledge/graph.ts";
import { knowledgeFeatures } from "../apps/api/src/knowledge/features.ts";
import { versionOf } from "../apps/api/src/knowledge/indexer.ts";
import type { ModelRouter } from "../apps/api/src/models/router.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import type { RetrievalRound } from "../apps/api/src/evaluation/retrieval.ts";
import { sqliteD1 } from "./_helpers/sqlite-d1.ts";

/**
 * W2 of the knowledge plan (ADR 0069): a reranker over the fused candidates, context per chunk written while
 * indexing, ADRs as decisions with "ersetzt durch", and a switch per project for each.
 */
const DIR = "docs/architecture/decisions";
const DECISIONS = [`${DIR}/0018-render-hosting.md`, `${DIR}/0020-vercel-hosting.md`, `${DIR}/0051-x.md`, `${DIR}/0055-y.md`, `${DIR}/0013-cms.md`, `${DIR}/0019-content.md`];

/** Embeddings are switched off; the reranker scores a passage by how often it names the word "Vercel". */
function fakeAi(reranker: "works" | "fails" = "works") {
  const calls: string[] = [];
  return {
    calls,
    async run(model: string, input: { query?: string; contexts?: { text: string }[] }) {
      calls.push(model);
      if (model !== RERANK_MODEL) throw new Error("no embeddings in this test");
      if (reranker === "fails") throw new Error("3040: capacity");
      return { response: (input.contexts ?? []).map((context, id) => ({ id, score: (context.text.match(/vercel/gi) ?? []).length })) };
    },
  };
}

function setup(reranker: "works" | "fails" = "works") {
  const db = sqliteD1();
  const ai = fakeAi(reranker);
  const kv = new Map<string, string>();
  const env = {
    DB: db, AI: ai, KNOWLEDGE: { query: async () => ({ matches: [] }), upsert: async () => ({}), deleteByIds: async () => ({}) },
    CONFIG: { get: async (key: string) => kv.get(key) ?? null, put: async (key: string, value: string) => void kv.set(key, value) },
  } as unknown as Env;
  return { db, env, ai, kv };
}

describe("ADRs as decisions", () => {
  it("reads replacements from both sides, whole or in part, and ignores related ADRs", () => {
    const newer = `# ADR 0020: Vercel\n\n- Status: accepted\n- Ersetzt: [ADR 0018](0018-render-hosting.md) (Render als Hosting).\n- Bezug: [ADR 0013](0013-cms.md)\n\n## Kontext\nErsetzt: ADR 0051 im Text zählt nicht.`;
    expect(decisionEdges(`${DIR}/0020-vercel-hosting.md`, newer, DECISIONS).map((edge) => [edge.from, edge.type, edge.to])).toEqual([
      [`doc:${DIR}/0020-vercel-hosting.md`, "supersedes", `doc:${DIR}/0018-render-hosting.md`],
    ]);
    // "superseded — ersetzt durch" replaces the whole ADR, even with "aus" later in the line.
    const older = "# ADR 0018\n\n- Status: superseded — ersetzt durch [ADR 0020](0020-vercel-hosting.md). Render liefert noch den alten Stand aus.";
    expect(decisionEdges(`${DIR}/0018-render-hosting.md`, older, DECISIONS)[0]).toMatchObject({ from: `doc:${DIR}/0020-vercel-hosting.md`, type: "supersedes" });
    // A named point, and an ADR named only by number, found through the list of ADRs.
    const partial = "# ADR 0055\n\n- **Status:** angenommen\n- **Ersetzt:** in ADR 0051 den Punkt 2\n- **Ergänzt:** ADR 0013";
    expect(decisionEdges(`${DIR}/0055-y.md`, partial, DECISIONS).map((edge) => [edge.type, edge.to])).toEqual([
      ["partly_supersedes", `doc:${DIR}/0051-x.md`],
      ["amends", `doc:${DIR}/0013-cms.md`],
    ]);
    // An old status section; a status that hands parts to several ADRs replaces each in part.
    expect(decisionEdges(`${DIR}/0013-cms.md`, "# ADR 0013\n\n## Status\n\nersetzt — Inhaltsmodell durch [ADR 0019](0019-content.md)\n\n## Kontext", DECISIONS)[0]).toMatchObject({ type: "partly_supersedes" });
    expect(decisionEdges("docs/notes.md", newer, DECISIONS)).toEqual([]);
  });

  it("makes ADRs decision nodes that carry their replacement as status", async () => {
    const { db, env } = setup();
    await db.prepare("INSERT INTO knowledge_sources (tenant_id, project_id, source, version, chunks) VALUES ('owner', 'p', ?, 'a', 1)").bind(`file:${DIR}/0018-render-hosting.md`).run();
    await replaceDocumentEdges(env.DB, "owner", "p", `${DIR}/0020-vercel-hosting.md`, "# ADR 0020\n\n- Ersetzt: [ADR 0018](0018-render-hosting.md)", DECISIONS);
    const graph = await loadProjectGraph(env.DB, "owner", "p");
    expect(graph.node(`doc:${DIR}/0018-render-hosting.md`)).toMatchObject({ type: "decision", label: "ADR 0018 · render-hosting", status: "ersetzt" });
    expect(implicitNode("doc:docs/guide.md").type).toBe("doc");
  });
});

describe("search with reranker", () => {
  async function index(env: Env) {
    await replaceSource(env, "owner", "p", `file:${DIR}/0018-render-hosting.md`, "a", [{ heading: "ADR 0018 › Hosting", text: "Hosting der Site auf Render." }]);
    await replaceSource(env, "owner", "p", "file:docs/hosting.md", "a", [{ heading: "Hosting", text: "Hosting: Site und Portal laufen auf Vercel, zwei Projekte, Vercel-Preview je Branch." }]);
  }

  it("orders the fused candidates anew and keeps the fused order for comparison", async () => {
    const { env, ai } = setup();
    await index(env);
    const result = await searchDetailed(env, "owner", "p", "Hosting Render Site", 8, { rerank: true });
    expect(result.reranked).toBe(true);
    expect(result.fused[0]).toBe(`file:${DIR}/0018-render-hosting.md`);
    expect(result.hits.map((hit) => hit.source)).toEqual(["file:docs/hosting.md", `file:${DIR}/0018-render-hosting.md`]);
    expect(ai.calls).toContain(RERANK_MODEL);
  });

  it("keeps the fused order when the reranker fails or is switched off", async () => {
    const failing = setup("fails");
    await index(failing.env);
    const result = await searchDetailed(failing.env, "owner", "p", "Hosting Render Site", 8, { rerank: true });
    expect(result).toMatchObject({ reranked: false });
    expect(result.hits[0]?.source).toBe(`file:${DIR}/0018-render-hosting.md`);

    const off = setup();
    await index(off.env);
    off.kv.set("knowledge:features:owner:p", JSON.stringify({ rerank: false }));
    expect(await knowledgeFeatures(off.env, "owner", "p")).toEqual({ rerank: false, context: false });
    expect((await search(off.env, "owner", "p", "Hosting Render Site"))[0]?.source).toBe(`file:${DIR}/0018-render-hosting.md`);
    expect(off.ai.calls).not.toContain(RERANK_MODEL);
  });

  it("says in the hit that an ADR is replaced, and by which", async () => {
    const { env } = setup();
    await index(env);
    await replaceDocumentEdges(env.DB, "owner", "p", `${DIR}/0020-vercel-hosting.md`, "# ADR 0020\n\n- Ersetzt: [ADR 0018](0018-render-hosting.md)", DECISIONS);
    await replaceDocumentEdges(env.DB, "owner", "p", `${DIR}/0018-render-hosting.md`, "# ADR 0018\n\n- Status: ersetzt durch [ADR 0020](0020-vercel-hosting.md)", DECISIONS);
    const hits = await search(env, "owner", "p", "Render");
    expect(hits.find((hit) => hit.source.includes("0018"))?.notes).toEqual([`ersetzt durch ADR 0020 (${DIR}/0020-vercel-hosting.md)`]);
    expect(hits.find((hit) => hit.source === "file:docs/hosting.md")?.notes).toBeUndefined();
  });
});

describe("context per chunk", () => {
  it("finds a chunk by the words of its context, and shows its own text", async () => {
    const { env } = setup("fails");
    await replaceSource(env, "owner", "p", "file:docs/limits.md", "a", [{ heading: "Grenzen", text: "Es sind 50 je Aufruf.", context: "Subrequest-Limit des Workers-Plans im Kapitel Grenzen." }]);
    const [hit] = await search(env, "owner", "p", "Subrequest-Limit");
    expect(hit).toMatchObject({ source: "file:docs/limits.md", text: "Es sind 50 je Aufruf." });
  });

  it("accepts only one string per chunk", () => {
    expect(parseContexts('Hier: ["Erster.", " Zweiter  Satz. "]', 2)).toEqual(["Erster.", "Zweiter Satz."]);
    expect(parseContexts('["nur einer"]', 2)).toBeNull();
    expect(parseContexts("kein JSON", 1)).toBeNull();
  });

  it("asks the model only for chunks whose text changed, and indexes the rest without when it fails", async () => {
    const { env } = setup();
    const asked: number[] = [];
    const router = {
      async chat(_alias: string, request: { messages: { content: string }[] }) {
        const count = (request.messages[1]?.content.match(/^\[\d+\]/gm) ?? []).length;
        asked.push(count);
        return { message: { content: JSON.stringify(Array.from({ length: count }, (_, index) => `Kontext ${index + 1}.`)) }, target: { provider: "fake", model: "m" }, usage: { inputTokens: 1, outputTokens: 1 }, price: {}, priceSource: "free", costUsd: 0, uncachedUsd: 0, attempts: [], keySource: "builtin" };
      },
    } as unknown as ModelRouter;
    const chunks = [{ heading: "A", text: "alt" }, { heading: "B", text: "neu" }];
    const known = new Map([["A\u0000alt", "Bekannter Kontext."]]);
    const result = await contextualize(env, { tenantId: "owner", projectId: "p", path: "docs/x.md", document: "# x", chunks, known, router, budget: new SubrequestBudget(5), privateContent: true });
    expect(asked).toEqual([1]);
    expect(result).toMatchObject({ written: 1, missing: 0 });
    expect(result.chunks.map((chunk) => chunk.context)).toEqual(["Bekannter Kontext.", "Kontext 1."]);

    const broken = { chat: async () => { throw new Error("no provider"); } } as unknown as ModelRouter;
    const failed = await contextualize(env, { tenantId: "owner", projectId: "p", path: "docs/x.md", document: "# x", chunks, known: new Map(), router: broken, budget: new SubrequestBudget(5), privateContent: true });
    expect(failed).toMatchObject({ written: 0, missing: 2 });
  });

  it("marks the version, so switching context indexes every document again", () => {
    expect(versionOf("abc", { context: false })).toBe("abc");
    expect(versionOf("abc", { context: true })).toBe("abc+ctx");
  });
});

describe("switches and rounds", () => {
  const owner = { "x-portal-scopes": "organization:write" };

  it("switches per project, starts indexing when context changes, and measures with and without the reranker", async () => {
    const started: string[] = [];
    const h = apiHarness({
      AI: fakeAi(),
      KNOWLEDGE: { query: async () => ({ matches: [] }), upsert: async () => ({}), deleteByIds: async () => ({}) },
      INDEXER: { get: (name: string) => ({ start: async () => (started.push(name), { status: "queued" }) }) },
    });
    await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES ('mnp', 'owner', 'Mein Projekt', 'devUgur/mnp', 'active', 'main', 'pr-only')").run();
    expect(((await h.request("/api/retrieval?project=mnp")).body as { features: unknown }).features).toEqual({ mnp: { rerank: true, context: false } });

    expect((await h.request("/api/retrieval/features", { method: "PUT", body: { projectId: "mnp", rerank: false } })).status).toBe(403);
    expect((await h.request("/api/retrieval/features", { method: "PUT", headers: owner, body: { projectId: "mnp", rerank: false } })).body).toEqual({ features: { rerank: false, context: false }, reindex: false });
    expect((await h.request("/api/retrieval/features", { method: "PUT", headers: owner, body: { projectId: "mnp", rerank: true, context: true } })).body).toEqual({ features: { rerank: true, context: true }, reindex: true });
    expect(started).toEqual(["owner:mnp"]);

    await replaceSource(h.env, "owner", "mnp", "file:docs/render.md", "v", [{ heading: "Render", text: "Hosting der Site auf Render." }]);
    await replaceSource(h.env, "owner", "mnp", "file:docs/hosting.md", "v", [{ heading: "Hosting", text: "Hosting der Site auf Vercel, Vercel-Preview je Branch." }]);
    await h.request("/api/retrieval/cases", { method: "POST", headers: owner, body: { projectId: "mnp", question: "Hosting Site Render", expected: ["docs/hosting.md"] } });
    const round = (await h.request("/api/retrieval/rounds", { method: "POST", headers: owner, body: { projectId: "mnp", label: "Reranker" } })).body as RetrievalRound;
    expect(round).toMatchObject({ features: { rerank: true, context: true }, mrr: 1, mrrFused: 0.5 });
    expect(round.results[0]).toMatchObject({ rank: 1, fusedRank: 2 });
    expect(((await h.request("/api/retrieval?project=mnp")).body as { rounds: RetrievalRound[] }).rounds[0]).toMatchObject({ recallFused: 1, mrrFused: 0.5 });
  });
});
