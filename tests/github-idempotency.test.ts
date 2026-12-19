import { afterEach, describe, expect, it, vi } from "vitest";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Phase 1 of the office master plan: a stage that runs twice after a crash must not leave a second commit or a second
 * pull request. Both tools answer a repeated call with what is already there.
 */
afterEach(() => vi.unstubAllGlobals());

const HEAD = "a".repeat(40);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

async function setup(routes: (url: string, method: string) => Response | null) {
  const h = apiHarness({ AGENT_GITHUB_TOKEN: "test-token" });
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES ('mnp', 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only')").run();
  const calls: { method: string; url: string; body?: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: typeof init?.body === "string" ? init.body : undefined });
    return routes(url, method) ?? json({ message: "Not Found" }, 404);
  }));
  const context = { env: h.env, tenantId: "owner", agentId: "developer", threadId: "t1", projectId: "mnp", taskId: "task", repo: "devUgur/mein-neues-projekt", budget: new SubrequestBudget() } as ToolContext;
  return { ...h, calls, context };
}

describe("repeating a commit", () => {
  const routes = (treeAfter: string) => (url: string, method: string) => {
    if (url.includes("/git/ref/heads/agent/readme")) return json({ object: { sha: HEAD } });
    if (url.includes(`/git/commits/${HEAD}`)) return json({ tree: { sha: "tree-1" } });
    if (url.endsWith("/git/trees") && method === "POST") return json({ sha: treeAfter });
    if (url.endsWith("/git/commits") && method === "POST") return json({ sha: "c".repeat(40), html_url: "https://github.com/x" });
    if (url.includes("/git/refs/heads/agent/readme") && method === "PATCH") return json({});
    return null;
  };
  const args = { branch: "agent/readme", message: "README erweitern", files: [{ path: "README.md", content: "# Projekt\n" }] };

  it("creates no second commit when the branch already holds exactly these files", async () => {
    const h = await setup(routes("tree-1"));
    const result = await toolByName("repo_commit_files")!.run(args, h.context);
    expect(result).toMatchObject({ commit: HEAD, unchanged: true });
    expect(h.calls.some((call) => call.method === "POST" && call.url.endsWith("/git/commits"))).toBe(false);
    expect(h.calls.some((call) => call.method === "PATCH")).toBe(false);
  });

  it("commits as before when the files change something", async () => {
    const h = await setup(routes("tree-2"));
    const result = (await toolByName("repo_commit_files")!.run(args, h.context)) as { commit: string; unchanged?: boolean };
    expect(result.commit).toBe("c".repeat(40));
    expect(result.unchanged).toBeUndefined();
    expect(h.calls.some((call) => call.method === "PATCH" && call.url.includes("/git/refs/heads/agent/readme"))).toBe(true);
  });
});

describe("repeating a pull request", () => {
  const args = { branch: "agent/readme", title: "README erweitern", body: "Was und warum" };

  it("returns the open pull request of the branch instead of opening a second one", async () => {
    const h = await setup((url) => (url.includes("/pulls?state=open") ? json([{ number: 12, html_url: "https://github.com/pr/12" }]) : null));
    expect(await toolByName("repo_open_pull_request")!.run(args, h.context)).toEqual({ number: 12, url: "https://github.com/pr/12", existing: true });
    expect(h.calls.some((call) => call.method === "POST")).toBe(false);
    expect(h.calls[0]?.url).toContain("base=main");
  });

  it("opens one when there is none", async () => {
    const h = await setup((url, method) => {
      if (url.includes("/pulls?state=open")) return json([]);
      if (url.includes("/git/ref/heads/agent/readme")) return json({ object: { sha: HEAD } });
      if (url.endsWith("/pulls") && method === "POST") return json({ number: 13, html_url: "https://github.com/pr/13" });
      return null;
    });
    expect(await toolByName("repo_open_pull_request")!.run(args, h.context)).toEqual({ number: 13, url: "https://github.com/pr/13" });
  });

  it("says that the branch is missing instead of passing on GitHub's 422 head invalid", async () => {
    const h = await setup((url) => (url.includes("/pulls?state=open") ? json([]) : null));
    await expect(toolByName("repo_open_pull_request")!.run(args, h.context)).rejects.toThrow(/Den Branch "agent\/readme" gibt es/);
    expect(h.calls.some((call) => call.method === "POST")).toBe(false);
  });
});

describe("approving a pull request", () => {
  const insert = (h: Awaited<ReturnType<typeof setup>>, id: string, action: string, args: Record<string, unknown>) =>
    h.db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, task_id, action, details, summary, expires_at) VALUES (?, 'owner', 'developer', 't1', 'task', ?, ?, 's', unixepoch() + 3600)")
      .bind(id, action, JSON.stringify({ args, projectId: "mnp", repo: "devUgur/mein-neues-projekt" })).run();
  const ticket = async (h: Awaited<ReturnType<typeof setup>>) => {
    await h.db.prepare("UPDATE projects SET key = 'MNP' WHERE id = 'mnp'").run();
    await h.db.prepare("INSERT INTO tasks (id, tenant_id, project_id, title, status, number) VALUES ('task', 'owner', 'mnp', 'README erweitern', 'doing', 7)").run();
  };

  it("is refused while the commit that creates its branch still waits, and leaves the approval open", async () => {
    const h = await setup(() => null);
    await ticket(h);
    await insert(h, "00000000-0000-4000-8000-000000000001", "repo_commit_files", { branch: "agent/readme", message: "m", files: [{ path: "README.md", content: "x" }] });
    await insert(h, "00000000-0000-4000-8000-000000000002", "repo_open_pull_request", { branch: "agent/readme", title: "t", body: "b" });
    const response = await h.request("/api/approvals/00000000-0000-4000-8000-000000000002", { method: "POST", body: { decision: "approve" } });
    expect(response.status).toBe(409);
    expect(h.calls).toEqual([]);
    expect(await h.db.prepare("SELECT status FROM approvals WHERE id = '00000000-0000-4000-8000-000000000002'").first()).toMatchObject({ status: "pending" });
  });

  it("runs the approved tool for the approval's ticket, so the commit carries its key", async () => {
    const h = await setup((url, method) => {
      if (url.includes("/git/ref/heads/agent/MNP-7-readme")) return json({ object: { sha: HEAD } });
      if (url.includes(`/git/commits/${HEAD}`)) return json({ tree: { sha: "tree-1" } });
      if (url.endsWith("/git/trees") && method === "POST") return json({ sha: "tree-2" });
      if (url.endsWith("/git/commits") && method === "POST") return json({ sha: "c".repeat(40), html_url: "https://github.com/x" });
      if (url.includes("/git/refs/heads/agent/MNP-7-readme") && method === "PATCH") return json({});
      return null;
    });
    await ticket(h);
    await insert(h, "00000000-0000-4000-8000-000000000003", "repo_commit_files", { branch: "agent/MNP-7-readme", message: "README erweitern", files: [{ path: "README.md", content: "x" }] });
    expect((await h.request("/api/approvals/00000000-0000-4000-8000-000000000003", { method: "POST", body: { decision: "approve" } })).status).toBe(200);
    const commit = h.calls.find((call) => call.method === "POST" && call.url.endsWith("/git/commits"));
    expect(JSON.parse(String(commit?.body)).message).toContain("MNP-7");
  });
});
