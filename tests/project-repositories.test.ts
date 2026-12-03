import { afterEach, describe, expect, it, vi } from "vitest";
import { apiHarness } from "./_helpers/api-env.ts";

/** ADR 0064, P1: a project owns several repositories; only the primary one is writable for agents. */

const OWNER = { "x-portal-scopes": "providers:write" };

/** GitHub answers /repos/<owner>/<name> for the repositories named here. */
function stubGithub(repos: Record<string, { private?: boolean; archived?: boolean; branch?: string }>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = String(input);
      const match = url.match(/\/repos\/([^/]+\/[^/?]+)$/);
      const found = match ? repos[match[1] ?? ""] : undefined;
      if (!match || !found) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
      const [owner = "", name = ""] = (match[1] ?? "").split("/");
      return new Response(
        JSON.stringify({ full_name: match[1], name, owner: { login: owner }, private: found.private ?? true, default_branch: found.branch ?? "main", archived: found.archived ?? false, fork: false, description: null, pushed_at: null }),
        { status: 200 },
      );
    }),
  );
}

function harness() {
  return apiHarness({ AGENT_GITHUB_TOKEN: "test-token" });
}

interface Repository {
  id: string;
  repo: string;
  role: string | null;
  primary: boolean;
}

interface Project {
  id: string;
  name: string;
  summary: string | null;
  repo: string | null;
  repositories: Repository[];
}

afterEach(() => vi.unstubAllGlobals());

describe("project repositories (ADR 0064)", () => {
  it("gives every project with a repository its primary row from the migration", async () => {
    const h = harness();
    const project = (await h.request("/api/projects/uguroezdamar")).body as Project;
    expect(project.repositories).toEqual([expect.objectContaining({ repo: "devUgur/uguroezdamar.com", primary: true, role: null })]);
    const list = (await h.request("/api/projects")).body as Project[];
    expect(list.find((entry) => entry.id === "uguroezdamar")?.repositories).toHaveLength(1);
  });

  it("attaches a further repository with a role, without making it the one agents write to", async () => {
    const h = harness();
    stubGithub({ "devUgur/mobile-app": { branch: "develop" } });
    const attached = await h.request("/api/projects/uguroezdamar/repositories", { method: "POST", headers: OWNER, body: { repo: "devUgur/mobile-app", role: "mobile" } });
    expect(attached.status).toBe(201);
    expect(attached.body).toMatchObject({ primary: false, created: true });

    const project = (await h.request("/api/projects/uguroezdamar")).body as Project;
    expect(project.repo).toBe("devUgur/uguroezdamar.com");
    expect(project.repositories.map((entry) => [entry.repo, entry.role, entry.primary])).toEqual([
      ["devUgur/uguroezdamar.com", null, true],
      ["devUgur/mobile-app", "mobile", false],
    ]);
    // The write paths of the agents still know only the primary repository.
    const writable = await h.db.rows<{ repo: string }>("SELECT repo FROM projects WHERE status = 'active' AND repo IS NOT NULL");
    expect(writable.map((row) => row.repo)).not.toContain("devUgur/mobile-app");

    const events = await h.db.rows<{ type: string; data: string }>("SELECT type, data FROM events WHERE type = 'project_repositories_changed'");
    expect(events).toHaveLength(1);
  });

  it("refuses a repository of another project, a foreign owner, an archived one and a bad role", async () => {
    const h = harness();
    await h.db.exec("INSERT INTO projects (id, tenant_id, name, repo, status) VALUES ('rc', 'owner', 'Repoan', 'devUgur/repoan', 'active')");
    await h.db.exec("INSERT INTO project_repositories (id, tenant_id, project_id, repo, is_primary) VALUES ('repo-rc', 'owner', 'rc', 'devUgur/repoan', 1)");
    stubGithub({ "devUgur/repoan": {}, "devUgur/old": { archived: true }, "someone/else": {} });
    const post = (body: unknown) => h.request("/api/projects/uguroezdamar/repositories", { method: "POST", headers: OWNER, body });
    expect((await post({ repo: "devUgur/repoan" })).status).toBe(409);
    expect((await post({ repo: "someone/else" })).status).toBe(403);
    expect((await post({ repo: "devUgur/old" })).status).toBe(409);
    expect((await post({ repo: "devUgur/repoan", role: "frontend" })).status).toBe(400);
    expect((await post({ repo: "kein-format" })).status).toBe(400);
  });

  it("needs the owner's scope for every change", async () => {
    const h = harness();
    expect((await h.request("/api/projects/uguroezdamar/repositories", { method: "POST", body: { repo: "devUgur/x" } })).status).toBe(403);
    expect((await h.request("/api/projects/uguroezdamar", { method: "PATCH", body: { name: "Neu" } })).status).toBe(403);
  });

  it("changes the role, detaches a further repository and keeps the primary one", async () => {
    const h = harness();
    stubGithub({ "devUgur/infra": {} });
    const { id } = (await h.request("/api/projects/uguroezdamar/repositories", { method: "POST", headers: OWNER, body: { repo: "devUgur/infra" } })).body as { id: string };
    expect((await h.request(`/api/projects/uguroezdamar/repositories/${id}`, { method: "PATCH", headers: OWNER, body: { role: "infra" } })).status).toBe(200);
    expect(((await h.request("/api/projects/uguroezdamar/repositories")).body as Repository[]).find((entry) => entry.id === id)?.role).toBe("infra");

    expect((await h.request("/api/projects/uguroezdamar/repositories/repo-uguroezdamar", { method: "DELETE", headers: OWNER })).status).toBe(409);
    expect((await h.request(`/api/projects/uguroezdamar/repositories/${id}`, { method: "DELETE", headers: OWNER })).status).toBe(200);
    expect(((await h.request("/api/projects/uguroezdamar/repositories")).body as Repository[]).map((entry) => entry.repo)).toEqual(["devUgur/uguroezdamar.com"]);

    // Detached, it can be attached again.
    expect((await h.request("/api/projects/uguroezdamar/repositories", { method: "POST", headers: OWNER, body: { repo: "devUgur/infra", role: "infra" } })).status).toBe(201);
  });

  it("gives a project without a repository its first one as the primary", async () => {
    const h = harness();
    await h.db.exec("INSERT INTO projects (id, tenant_id, name, status) VALUES ('leer', 'owner', 'Leeres Projekt', 'active')");
    stubGithub({ "devUgur/neu": { private: false, branch: "trunk" } });
    const attached = await h.request("/api/projects/leer/repositories", { method: "POST", headers: OWNER, body: { repo: "devUgur/neu", role: "web" } });
    expect(attached.body).toMatchObject({ primary: true, created: true });
    const project = (await h.request("/api/projects/leer")).body as Project & { visibility: string; defaultBranch: string };
    expect(project).toMatchObject({ repo: "devUgur/neu", visibility: "public", defaultBranch: "trunk" });
    expect(project.repositories).toEqual([expect.objectContaining({ repo: "devUgur/neu", role: "web", primary: true })]);
  });

  it("renames and describes a project", async () => {
    const h = harness();
    const patch = (body: unknown) => h.request("/api/projects/uguroezdamar", { method: "PATCH", headers: OWNER, body });
    expect((await patch({ name: "uguroezdamar.com", summary: "Website, Portal, Office und Agenten-API." })).status).toBe(200);
    expect((await h.request("/api/projects/uguroezdamar")).body).toMatchObject({ name: "uguroezdamar.com", summary: "Website, Portal, Office und Agenten-API." });
    expect((await patch({ name: "x" })).status).toBe(400);
    expect((await patch({ summary: "y".repeat(501) })).status).toBe(400);
    expect((await patch({ summary: null })).status).toBe(200);
    expect(((await h.request("/api/projects/uguroezdamar")).body as Project).summary).toBeNull();
    expect((await h.request("/api/projects/gibt-es-nicht", { method: "PATCH", headers: OWNER, body: { name: "Neu" } })).status).toBe(404);
    // A PATCH without name or summary still reaches the data policy (index.ts).
    expect((await patch({ modelPolicy: "strict" })).status).toBe(200);
  });

  it("frees the repositories of a removed project and lists attached ones as taken", async () => {
    const h = harness();
    await h.db.exec("INSERT INTO projects (id, tenant_id, name, repo, status) VALUES ('rc', 'owner', 'Repoan', 'devUgur/repoan', 'active')");
    await h.db.exec("INSERT INTO project_repositories (id, tenant_id, project_id, repo, is_primary) VALUES ('repo-rc', 'owner', 'rc', 'devUgur/repoan', 1)");
    stubGithub({ "devUgur/repoan-docs": {} });
    await h.request("/api/projects/rc/repositories", { method: "POST", headers: OWNER, body: { repo: "devUgur/repoan-docs", role: "docs" } });
    expect((await h.request("/api/projects/rc", { method: "DELETE" })).status).toBe(200);
    const left = await h.db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM project_repositories WHERE project_id = 'rc' AND status = 'active'");
    expect(Number(left[0]?.n)).toBe(0);
    expect((await h.request("/api/projects/rc")).status).toBe(404);
  });

  it("no longer serves portfolio projects", async () => {
    const h = harness();
    expect((await h.request("/api/portfolio-projects")).status).toBe(404);
  });
});
