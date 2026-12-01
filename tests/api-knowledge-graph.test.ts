import { describe, expect, it } from "vitest";
import { documentEdges, loadProjectGraph, recordEdges, replaceDocumentEdges, resolvePath } from "../apps/api/src/knowledge/graph.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** The knowledge graph (ADR 0056, G1): read from the work tables, plus recorded edges for commits, PRs and documents. */
async function seeded() {
  const h = apiHarness();
  await h.db.exec(`
    INSERT INTO projects (id, tenant_id, name, repo, status) VALUES ('gp', 'owner', 'Graph-Projekt', 'devUgur/graph', 'active');
    INSERT INTO projects (id, tenant_id, name, repo, status) VALUES ('fremd', 'anderer', 'Fremd', 'x/y', 'active');
    INSERT INTO sprints (id, tenant_id, project_id, name, goal, status) VALUES ('s1', 'owner', 'gp', 'Sprint 1', 'Login prüfbar', 'active');
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('ini', 'owner', 'gp', 'Anmeldung', 'in_progress', 'initiative');
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind, parent_id) VALUES ('epic', 'owner', 'gp', 'Login', 'in_progress', 'epic', 'ini');
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind, parent_id, sprint_id, agent_id) VALUES ('t1', 'owner', 'gp', 'Login-Formular', 'done', 'task', 'epic', 's1', 'developer');
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind, parent_id, sprint_id, seat_id) VALUES ('t2', 'owner', 'gp', 'Login mit Passkey', 'backlog', 'task', 'epic', 's1', 'node:n1');
    INSERT INTO task_dependencies (tenant_id, task_id, depends_on) VALUES ('owner', 't2', 't1');
    INSERT INTO runs (id, tenant_id, agent_id, project_id, task_id, kind, status, started_at, seat_id) VALUES ('r1', 'owner', 'developer', 'gp', 't1', 'task', 'done', 1764590400000, NULL);
    INSERT INTO tasks (id, tenant_id, project_id, title, status) VALUES ('other', 'anderer', 'fremd', 'Fremdes Ticket', 'backlog')
  `);
  await h.db.prepare("INSERT INTO knowledge_sources (tenant_id, project_id, source, version, chunks) VALUES ('owner', 'gp', 'file:docs/auth.md', 'a', 1)").run();
  await h.db.prepare("INSERT INTO knowledge_sources (tenant_id, project_id, source, version, chunks) VALUES ('owner', 'gp', 'file:docs/adr/0001.md', 'b', 1)").run();
  await recordEdges(h.env.DB, {
    tenantId: "owner",
    projectId: "gp",
    origin: "tool:repo_commit_files",
    edges: [
      { from: "task:t1", type: "committed", to: "commit:abcdef1234", toLabel: "abcdef1 Login-Formular", evidence: "https://github.com/devUgur/graph/commit/abcdef1234" },
      { from: "commit:abcdef1234", type: "touches", to: "file:src/login.ts" },
      { from: "task:t1", type: "opened", to: "pr:7", toLabel: "#7 Login-Formular", evidence: "https://github.com/devUgur/graph/pull/7" },
    ],
  });
  await replaceDocumentEdges(h.env.DB, "owner", "gp", "docs/auth.md", "Siehe [ADR](adr/0001.md) und `src/login.ts`.");
  return h;
}

describe("knowledge graph", () => {
  it("reads documents' links and code paths without a model", () => {
    expect(resolvePath("docs/a/b.md", "../c.md")).toBe("docs/c.md");
    expect(resolvePath("docs/b.md", "https://x.dev/a.md")).toBeNull();
    expect(documentEdges("docs/x.md", "[a](./y.md#teil) `apps/api/src/index.ts` `docs/z.md` [x](x.md)")).toEqual([
      { from: "doc:docs/x.md", type: "links", to: "doc:docs/y.md", evidence: "docs/x.md" },
      { from: "doc:docs/x.md", type: "mentions", to: "file:apps/api/src/index.ts", evidence: "docs/x.md" },
      { from: "doc:docs/x.md", type: "links", to: "doc:docs/z.md", evidence: "docs/x.md" },
    ]);
  });

  it("connects work, runs, commits and documents of one project", async () => {
    const h = await seeded();
    const graph = await loadProjectGraph(h.env.DB, "owner", "gp");
    expect(graph.summary().nodes).toMatchObject({ project: 1, initiative: 1, epic: 1, task: 2, sprint: 1, run: 1, commit: 1, pr: 1, file: 1, doc: 2, seat: 2 });
    const file = graph.resolve("src/login.ts")!;
    expect(file.id).toBe("file:src/login.ts");
    const around = graph.neighbors(file.id, { depth: 2 }).map((entry) => `${entry.direction} ${entry.edge} ${entry.node.id}`);
    expect(around).toEqual(expect.arrayContaining(["in touches commit:abcdef1234", "in mentions doc:docs/auth.md", "in committed task:t1"]));
    // The ticket names everything it is part of: plan, sprint, dependency, person, run and result.
    const ticket = graph.neighbors("task:t1").map((entry) => `${entry.direction} ${entry.edge} ${entry.node.id}`);
    expect(ticket).toEqual(expect.arrayContaining(["out part_of task:epic", "out in_sprint sprint:s1", "out assigned_to agent:developer", "in depends_on task:t2", "in worked_on run:r1", "out opened pr:7"]));
    expect(graph.resolve("Login")?.id).toBe("task:epic");
    expect(graph.node("pr:7")?.label).toBe("#7 Login-Formular");
    expect(graph.list({ query: "Fremd" })).toEqual([]);
  });

  it("replaces a document's edges when it is indexed again", async () => {
    const h = await seeded();
    await replaceDocumentEdges(h.env.DB, "owner", "gp", "docs/auth.md", "Nur noch `src/passkey.ts`.");
    const graph = await loadProjectGraph(h.env.DB, "owner", "gp");
    expect(graph.neighbors("doc:docs/auth.md").map((entry) => entry.node.id).sort()).toEqual(["file:src/passkey.ts", "project:gp"]);
  });

  it("serves overview, lists and neighbours per project and tenant", async () => {
    const h = await seeded();
    const overview = await h.request("/api/projects/gp/graph");
    expect(overview.status).toBe(200);
    expect((overview.body as { nodes: Record<string, number> }).nodes.task).toBe(2);
    const tasks = await h.request("/api/projects/gp/graph/nodes?type=task");
    expect((tasks.body as { nodes: { label: string }[] }).nodes.map((node) => node.label)).toEqual(["Login mit Passkey", "Login-Formular"]);
    const node = await h.request(`/api/projects/gp/graph/node?id=${encodeURIComponent("task:t2")}&edges=depends_on,placed_on`);
    expect((node.body as { neighbors: { edge: string; node: { label: string } }[] }).neighbors.map((entry) => `${entry.edge} ${entry.node.label}`).sort()).toEqual(["depends_on Login-Formular", "placed_on node:n1"]);
    expect((await h.request("/api/projects/gp/graph/nodes?type=unsinn")).status).toBe(400);
    expect((await h.request("/api/projects/gp/graph/node?id=gibtsnicht")).status).toBe(404);
    expect((await h.request("/api/projects/fremd/graph")).status).toBe(404);
  });

  it("answers agents in short lines", async () => {
    const h = await seeded();
    const context = { env: h.env, tenantId: "owner", agentId: "developer", projectId: "gp", repo: "devUgur/graph", budget: { take: () => undefined, remaining: 40 } } as unknown as ToolContext;
    const result = (await toolByName("graph_neighbors")!.run({ node: "src/login.ts", depth: "2" }, context)) as { node: string; neighbors: string[] };
    expect(result.node).toBe("file:src/login.ts „src/login.ts“");
    expect(result.neighbors).toContain("←touches commit:abcdef1234 „abcdef1 Login-Formular“");
    expect(result.neighbors).toContain("←committed task:t1 „Login-Formular“ [done] (über commit:abcdef1234)");
    expect(await toolByName("graph_neighbors")!.run({ node: "x" }, { ...context, projectId: "" })).toMatchObject({ note: expect.stringContaining("Firmenebene") });
  });
});
