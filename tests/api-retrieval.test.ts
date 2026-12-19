import { describe, expect, it } from "vitest";
// The API first, as the application loads it: the modules below are part of its import graph.
import { apiHarness } from "./_helpers/api-env.ts";
import { argument, normalizeSources, proposalsFrom, type RetrievalCase, type RetrievalRound, scoreHits, summarize } from "../apps/api/src/evaluation/retrieval.ts";
import { caseResults, runMeasures } from "../apps/api/src/evaluation/regression.ts";
import { replaceSource } from "../apps/api/src/knowledge/store.ts";

/**
 * W1 of the knowledge plan: a collection of questions with the sources the search must find, proposals from real
 * runs, and rounds that measure the search (Recall@8, MRR) without a model.
 */
const owner = { "x-portal-scopes": "organization:write" };
const NOW = Date.now();

async function project(h: ReturnType<typeof apiHarness>) {
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES ('mnp', 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only')").run();
}

const view = async (h: ReturnType<typeof apiHarness>) => (await h.request("/api/retrieval?project=mnp")).body as { cases: RetrievalCase[]; rounds: RetrievalRound[]; limit: number };

describe("scoring the search", () => {
  it("counts the expected sources among the first eight and the rank of the first right one", () => {
    const hits = ["file:a.md", "file:b.md", "file:c.md", "file:a.md"];
    expect(scoreHits(["file:b.md", "file:x.md"], hits)).toEqual({ recall: 0.5, rank: 2, found: ["file:b.md"], missed: ["file:x.md"] });
    expect(scoreHits(["file:x.md"], hits)).toMatchObject({ recall: 0, rank: null });
    // A source only below rank eight is not found.
    expect(scoreHits(["file:i.md"], [...Array.from({ length: 8 }, (_, index) => `file:${index}.md`), "file:i.md"])).toMatchObject({ recall: 0, rank: null });
  });

  it("averages Recall@8 and MRR over the cases", () => {
    const score = (recall: number, rank: number | null) => ({ caseId: "c", question: "q", recall, rank, found: [], missed: [], ms: 10, vectors: false });
    expect(summarize([score(1, 1), score(0.5, 4), score(0, null)])).toEqual({ recallAt8: 0.5, mrr: 0.4167, meanMs: 10 });
    expect(summarize([])).toEqual({ recallAt8: null, mrr: null, meanMs: null });
  });

  it("names sources as the index does", () => {
    expect(normalizeSources(["docs/a.md", "file:docs/a.md", "./README.md", "../etc/passwd", "task:11111111-2222-4333-8444-555555555555", ""])).toEqual([
      "file:docs/a.md", "file:README.md", "task:11111111-2222-4333-8444-555555555555",
    ]);
    expect(normalizeSources("docs/a.md\ndocs/b.md")).toEqual(["file:docs/a.md", "file:docs/b.md"]);
  });
});

describe("proposals from real runs", () => {
  const row = (run: string, tool: string, args: Record<string, unknown> | string) => ({ tenant_id: "owner", project_id: "mnp", run_id: run, tool, args_preview: typeof args === "string" ? args : JSON.stringify(args) });

  it("read an argument from a preview that was cut off", () => {
    expect(argument('{"query":"Wo wird die \\"Freigabe\\" geprüft","repo":"devUgur/mein-n', "query")).toBe('Wo wird die "Freigabe" geprüft');
    expect(argument('{"path":"apps/api/src/aut', "path")).toBeNull();
  });

  it("propose a search with the files its run read before the next search", () => {
    const proposals = proposalsFrom([
      row("r1", "knowledge_search", { query: "Freigabe prüfen" }),
      row("r1", "repo_read_file", { path: "apps/api/src/approvals.ts" }),
      row("r1", "repo_read_file", { path: "/apps/api/src/approvals.ts" }),
      row("r1", "knowledge_search", { query: "nichts gelesen" }),
      row("r1", "knowledge_search", { query: "Limits" }),
      row("r1", "repo_read_file", { path: "docs/limits.md" }),
      // Another run: the open search of r1 ends with it, and a read without a search before proposes nothing.
      row("r2", "repo_read_file", { path: "README.md" }),
      row("r2", "knowledge_search", { query: "Freigabe prüfen" }),
      row("r2", "repo_read_file", { path: "other.ts" }),
    ]);
    expect(proposals).toEqual([
      { tenantId: "owner", projectId: "mnp", runId: "r1", question: "Freigabe prüfen", expected: ["file:apps/api/src/approvals.ts"] },
      { tenantId: "owner", projectId: "mnp", runId: "r1", question: "Limits", expected: ["file:docs/limits.md"] },
    ]);
  });
});

describe("the retrieval collection", () => {
  it("takes proposals from the runs once, and only the owner's confirmation makes them count", async () => {
    const h = apiHarness();
    await project(h);
    const call = (id: number, tool: string, args: object, ok = 1) =>
      h.db.prepare("INSERT INTO tool_calls (id, tenant_id, run_id, agent_id, project_id, tool, args_preview, ok, ts) VALUES (?, 'owner', 'r1', 'developer', 'mnp', ?, ?, ?, ?)").bind(id, tool, JSON.stringify(args), ok, NOW - 1_000).run();
    await call(1, "knowledge_search", { query: "Wo steht das Limit je Projekt" });
    // A path the agent guessed wrong: the read failed, so it is no source.
    await call(2, "repo_read_file", { path: "docs/geraten.md" }, 0);
    await call(3, "repo_read_file", { path: "docs/limits.md" });

    expect((await h.request("/api/retrieval/propose", { method: "POST", body: { projectId: "mnp" } })).status).toBe(403);
    expect((await h.request("/api/retrieval/propose", { method: "POST", headers: owner, body: { projectId: "mnp" } })).body).toEqual({ added: 1 });
    expect((await h.request("/api/retrieval/propose", { method: "POST", headers: owner, body: { projectId: "mnp" } })).body).toEqual({ added: 0 });
    const [proposal] = (await view(h)).cases;
    expect(proposal).toMatchObject({ question: "Wo steht das Limit je Projekt", status: "proposed", origin: "run", sourceRunId: "r1", expected: [{ source: "file:docs/limits.md", indexed: false }] });

    // A proposal is not measured.
    expect((await h.request("/api/retrieval/rounds", { method: "POST", headers: owner, body: { projectId: "mnp" } })).status).toBe(400);
    // Rejected, it does not come back.
    expect((await h.request(`/api/retrieval/cases/${proposal!.id}`, { method: "PUT", headers: owner, body: { status: "rejected" } })).status).toBe(200);
    await h.request("/api/retrieval/propose", { method: "POST", headers: owner, body: { projectId: "mnp" } });
    expect((await view(h)).cases).toEqual([]);
  });

  it("measures the search against the confirmed questions", async () => {
    const h = apiHarness();
    await project(h);
    await replaceSource(h.env, "owner", "mnp", "file:docs/limits.md", "v1", [{ heading: "Limits", text: "Das Limit je Projekt steht in den Einstellungen unter Berechtigungen." }]);
    await replaceSource(h.env, "owner", "mnp", "file:README.md", "v1", [{ heading: "Projekt", text: "Ein Projekt für Tests." }]);

    const created = await h.request("/api/retrieval/cases", { method: "POST", headers: owner, body: { projectId: "mnp", question: "Limit je Projekt Einstellungen", expected: ["docs/limits.md"] } });
    expect(created.status).toBe(201);
    await h.request("/api/retrieval/cases", { method: "POST", headers: owner, body: { projectId: "mnp", question: "Wo ist der Code-Graph", expected: ["apps/api/src/code-graph.ts"] } });
    expect((await h.request("/api/retrieval/cases", { method: "POST", headers: owner, body: { projectId: "mnp", question: "ohne Quelle", expected: [] } })).status).toBe(400);
    const cases = (await view(h)).cases;
    expect(cases.find((entry) => entry.question.startsWith("Limit"))?.expected).toEqual([{ source: "file:docs/limits.md", indexed: true }]);

    const round = await h.request("/api/retrieval/rounds", { method: "POST", headers: owner, body: { projectId: "mnp", label: "Ausgangswert" } });
    expect(round.status).toBe(201);
    // One question found at rank 1, the other's source is not in the index: Recall@8 and MRR are both one half.
    expect(round.body).toMatchObject({ label: "Ausgangswert", cases: 2, recallAt8: 0.5, mrr: 0.5, withVectors: 0 });
    expect((await view(h)).rounds).toHaveLength(1);
  });

  it("takes a written proposal without confirming it and without overwriting a question", async () => {
    const h = apiHarness();
    await project(h);
    const propose = (question: string) => h.request("/api/retrieval/cases", { method: "POST", headers: owner, body: { projectId: "mnp", question, expected: ["docs/a.md"], propose: true } });
    expect((await propose("Wo steht a")).status).toBe(201);
    expect((await propose("Wo steht a")).status).toBe(409);
    expect((await view(h)).cases).toEqual([expect.objectContaining({ question: "Wo steht a", status: "proposed", origin: "owner" })]);
  });
});

describe("run measures of a regression round", () => {
  it("count tool calls and distinct files read per ticket, and only in the cloud", () => {
    const measures = runMeasures([
      { task_id: "t1", tool: "knowledge_search", args_preview: '{"query":"x"}' },
      { task_id: "t1", tool: "repo_read_file", args_preview: '{"path":"a.ts"}' },
      { task_id: "t1", tool: "repo_read_file", args_preview: '{"path":"/a.ts"}' },
      { task_id: "t1", tool: "repo_read_file", args_preview: '{"path":"b.ts"}' },
    ]);
    expect(measures.get("t1")).toEqual({ toolCalls: 4, filesRead: 2, skillReads: [] });
    const row = (task: string, seat: string | null) => ({
      case_id: `c-${task}`, title: task, task_id: task, step_id: `s-${task}`, run_id: "w", step: "implement", thread_id: `th-${task}`, attempt: 1, status: "done",
      started_at: 1, finished_at: 61, verdict: null, provider: "anthropic", model: "claude", seat_id: seat, cost_usd: 0,
    });
    const [cloud, machine] = caseResults([row("t1", null), row("t2", "node:abc")], measures);
    expect(cloud).toMatchObject({ toolCalls: 4, filesRead: 2 });
    expect(machine).toMatchObject({ place: "machine", toolCalls: null, filesRead: null });
  });
});
