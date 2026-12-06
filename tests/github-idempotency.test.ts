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
  const calls: { method: string; url: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url });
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
      if (url.endsWith("/pulls") && method === "POST") return json({ number: 13, html_url: "https://github.com/pr/13" });
      return null;
    });
    expect(await toolByName("repo_open_pull_request")!.run(args, h.context)).toEqual({ number: 13, url: "https://github.com/pr/13" });
  });
});
