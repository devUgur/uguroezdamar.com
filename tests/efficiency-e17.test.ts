import { afterEach, describe, expect, it, vi } from "vitest";
import { describeApproval } from "../apps/api/src/approvals.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import { addedMatches, applyEdits, commitProblem, logExcerpt } from "../apps/api/src/tools/github.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { commentReview, reviewCommentBody } from "../apps/api/src/work/review-comment.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Efficiency plan E17, tools for the gaps: why the CI is red (ci_logs), a partial change instead of a whole file
 * (edits in repo_commit_files), search and diff on a branch (repo_search_code with ref, repo_diff), and the QA's
 * verdict as a comment on the pull request. GitHub is stubbed; nothing here calls a model.
 */
afterEach(() => vi.unstubAllGlobals());

const HEAD = "a".repeat(40);
const REPO = "devUgur/mein-neues-projekt";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const base64 = (text: string) => Buffer.from(text, "utf8").toString("base64");

async function setup(routes: (url: string, method: string) => Response | null) {
  const h = apiHarness({ AGENT_GITHUB_TOKEN: "test-token" });
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES ('mnp', 'owner', 'Mein neues Projekt', ?, 'active', 'main', 'pr-only')").bind(REPO).run();
  const calls: { method: string; url: string; body?: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: typeof init?.body === "string" ? init.body : undefined });
    return routes(url, method) ?? json({ message: "Not Found" }, 404);
  }));
  let foreign = false;
  const context = { env: h.env, tenantId: "owner", agentId: "developer", threadId: "t1", projectId: "mnp", taskId: "task", repo: REPO, budget: new SubrequestBudget(), markForeign: async () => { foreign = true; } } as ToolContext;
  return { ...h, calls, context, foreign: () => foreign };
}

describe("ci_logs", () => {
  const run = (id: number, name: string, conclusion: string | null) => ({ id, name, status: conclusion ? "completed" : "in_progress", conclusion, html_url: `https://github.com/x/${id}`, head_sha: HEAD });
  const log = ["2026-12-13T10:00:00.1234567Z Run pnpm test", ...Array.from({ length: 400 }, (_, index) => `2026-12-13T10:00:01.0000000Z ok ${index}`), "2026-12-13T10:00:02.0000000Z FAIL tests/due.test.ts > Fälligkeit", "2026-12-13T10:00:02.1000000Z ##[error]Process completed with exit code 1.", "2026-12-13T10:00:03.0000000Z Post job cleanup."].join("\n");
  const routes = (pulls: unknown[]) => (url: string) => {
    if (url.includes("/check-runs?")) return json({ check_runs: [run(1, "test", "failure"), run(2, "lint", "success"), run(3, "build", null)] });
    if (url.includes(`/commits/${HEAD}/pulls`)) return json(pulls);
    if (url.includes("/check-runs/1/annotations")) return json([{ path: "tests/due.test.ts", start_line: 12, annotation_level: "failure", message: "expected 1 to be 2" }, { path: ".github", start_line: 1, annotation_level: "notice", message: "Hinweis" }]);
    if (url.includes("/actions/jobs/1/logs")) return new Response(log);
    return null;
  };

  it("gives the errors and the end of the log of every failed check, and nothing of the green ones", async () => {
    const h = await setup(routes([{ user: { login: "ugurdev", type: "User" }, head: { ref: "agent/due", repo: { full_name: REPO } }, base: { repo: { full_name: REPO } } }]));
    const result = (await toolByName("ci_logs")!.run({ ref: "agent/due" }, h.context)) as { commit: string; failed: { name: string; errors: string[]; log: string }[]; foreign?: boolean };
    expect(result.commit).toBe(HEAD);
    expect(result.failed.map((job) => job.name)).toEqual(["test"]);
    expect(result.failed[0]!.errors).toEqual(["tests/due.test.ts:12 expected 1 to be 2"]);
    expect(result.failed[0]!.log).toContain("FAIL tests/due.test.ts > Fälligkeit");
    expect(result.failed[0]!.log).toContain("##[error]Process completed with exit code 1.");
    // Timestamps are gone, and the excerpt is bounded.
    expect(result.failed[0]!.log).not.toContain("2026-12-13T");
    expect(result.failed[0]!.log.length).toBeLessThanOrEqual(5_000);
    expect(result.foreign).toBeUndefined();
    expect(h.foreign()).toBe(false);
    expect(h.calls.some((call) => call.url.includes("/jobs/2/"))).toBe(false);
  });

  it("marks the log of a pull request from a fork as foreign before it is read", async () => {
    const h = await setup(routes([{ user: { login: "fremd", type: "User" }, head: { ref: "patch-1", repo: { full_name: "fremd/mein-neues-projekt" } }, base: { repo: { full_name: REPO } } }]));
    expect(await toolByName("ci_logs")!.run({ ref: HEAD }, h.context)).toMatchObject({ foreign: true });
    expect(h.foreign()).toBe(true);
  });

  it("says so when nothing failed", async () => {
    const h = await setup((url) => (url.includes("/check-runs?") ? json({ check_runs: [run(2, "lint", "success"), run(3, "build", null)] }) : null));
    expect(await toolByName("ci_logs")!.run({ ref: "agent/due" }, h.context)).toMatchObject({ failed: [], note: "Kein fehlgeschlagener Check: 1 laufen noch, 1 sind grün." });
  });

  it("cuts a log at a line start and keeps its end when there is no error marker", () => {
    const text = Array.from({ length: 300 }, (_, index) => `Zeile ${index} ${"x".repeat(40)}`).join("\n");
    const excerpt = logExcerpt(text, 1_000);
    expect(excerpt.length).toBeLessThanOrEqual(1_000);
    expect(excerpt.startsWith("Zeile ")).toBe(true);
    expect(excerpt.endsWith(`Zeile 299 ${"x".repeat(40)}`)).toBe(true);
  });
});

describe("a partial change in a commit", () => {
  it("replaces exactly the named place and refuses a place that is missing or not unique", () => {
    expect(applyEdits("a\nb\nc\n", [{ old: "b\n", new: "B\nB2\n" }, { old: "c", new: "C" }], "x.ts")).toBe("a\nB\nB2\nC\n");
    expect(() => applyEdits("a\nb\n", [{ old: "z", new: "y" }], "x.ts")).toThrow("old steht nicht in der Datei");
    expect(() => applyEdits("a\na\n", [{ old: "a", new: "y" }], "x.ts")).toThrow("mehrfach");
  });

  it("is checked before anyone is asked, and named as a change in the approval", () => {
    const args = { branch: "agent/due", message: "Fälligkeit", files: [{ path: "src/a.ts", edits: [{ old: "1", new: "2\n3" }] }] };
    expect(commitProblem(args)).toBeNull();
    expect(commitProblem({ ...args, files: [{ path: "src/a.ts" }] })).toContain("edits");
    expect(commitProblem({ ...args, files: [{ path: "src/a.ts", edits: [{ old: "", new: "x" }] }] })).toContain("Änderung 1");
    expect(describeApproval("repo_commit_files", args).summary).toContain("1 Datei, 2 Zeilen: ändern src/a.ts");
  });

  it("commits the whole file as it stands on the branch, with the change applied", async () => {
    const h = await setup((url, method) => {
      if (url.includes("/git/ref/heads/agent/due")) return json({ object: { sha: HEAD } });
      if (url.includes(`/contents/src/a.ts?ref=${HEAD}`)) return json({ type: "file", encoding: "base64", content: base64("const due = 1;\nexport { due };\n") });
      if (url.includes(`/git/commits/${HEAD}`)) return json({ tree: { sha: "tree-1" } });
      if (url.endsWith("/git/trees") && method === "POST") return json({ sha: "tree-2" });
      if (url.endsWith("/git/commits") && method === "POST") return json({ sha: "c".repeat(40), html_url: "https://github.com/x" });
      if (url.includes("/git/refs/heads/agent/due") && method === "PATCH") return json({});
      return null;
    });
    const commit = toolByName("repo_commit_files")!;
    await commit.run({ branch: "agent/due", message: "Fälligkeit", files: [{ path: "src/a.ts", edits: [{ old: "due = 1", new: "due = 2" }] }] }, h.context);
    const tree = JSON.parse(h.calls.find((call) => call.url.endsWith("/git/trees"))!.body!) as { tree: { path: string; content: string }[] };
    expect(tree.tree).toEqual([{ path: "src/a.ts", mode: "100644", type: "blob", content: "const due = 2;\nexport { due };\n" }]);
    // A place that is not in the file leaves the branch as it is.
    const before = h.calls.length;
    await expect(commit.run({ branch: "agent/due", message: "x", files: [{ path: "src/a.ts", edits: [{ old: "gibt es nicht", new: "y" }] }] }, h.context)).rejects.toThrow("old steht nicht in der Datei");
    expect(h.calls.slice(before).some((call) => call.method !== "GET")).toBe(false);
  });
});

describe("search and diff on a branch", () => {
  const files = [
    { filename: "src/due.ts", status: "added", additions: 2, deletions: 0, patch: "@@ -0,0 +1,2 @@\n+export const dueDate = 1;\n+// neu" },
    { filename: "src/old.ts", status: "removed", additions: 0, deletions: 1, patch: "@@ -1 +0,0 @@\n-export const dueDate = 0;" },
    { filename: "docs/a.md", status: "modified", additions: 1, deletions: 1, patch: "@@ -1 +1 @@\n-alt dueDate\n+neu" },
    { filename: "pnpm-lock.yaml", status: "modified", additions: 900, deletions: 900, patch: "x".repeat(50_000) },
  ];
  const routes = (url: string) => {
    if (url.includes("/search/code")) return json({ total_count: 2, items: [{ path: "src/old.ts" }, { path: "src/list.ts" }] });
    if (url.includes("/compare/main...agent%2Fdue")) return json({ ahead_by: 2, behind_by: 0, files });
    return null;
  };

  it("finds what the branch added, and drops what it removed", async () => {
    const h = await setup(routes);
    const search = toolByName("repo_search_code")!;
    expect(await search.run({ query: "dueDate" }, h.context)).toEqual({ total: 2, paths: ["src/old.ts", "src/list.ts"] });
    // Only added lines count: docs/a.md lost the word.
    expect(await search.run({ query: "dueDate language:ts", ref: "agent/due" }, h.context)).toMatchObject({ paths: ["src/list.ts"], ref: "agent/due", onBranch: ["src/due.ts"] });
    expect(addedMatches({ filename: "src/Due.ts", patch: "+x" }, ["due"])).toBe(true);
    expect(addedMatches({ filename: "a.ts", patch: "+++ b/due\n-due" }, ["due"])).toBe(false);
  });

  it("shows the diff of a branch against the target branch, bounded, a lock file only by name", async () => {
    const h = await setup(routes);
    const diff = toolByName("repo_diff")!;
    const result = (await diff.run({ ref: "agent/due" }, h.context)) as { base: string; ahead: number; changed: number; files: { path: string; patch: string; generated?: boolean }[]; truncated: boolean };
    expect(result).toMatchObject({ base: "main", ahead: 2, changed: 4, truncated: false });
    expect(result.files.map((file) => file.path)).toEqual(["src/due.ts", "src/old.ts", "docs/a.md", "pnpm-lock.yaml"]);
    expect(result.files[3]).toMatchObject({ generated: true });
    expect(result.files[3]!.patch).not.toContain("xxxx");
    expect(await diff.run({ ref: "agent/due", path: "src" }, h.context)).toMatchObject({ changed: 2 });
  });
});

describe("the QA's verdict at the pull request", () => {
  const review = { tenantId: "owner", taskId: "task-1", reviewId: "12345678-aaaa", verdict: "changes_requested", summary: "Die Spalte fehlt.\n<!-- versteckt -->", findings: ["due_at ist nicht in der Migration"], claims: [{ key: "A1", state: "failed" }] };

  it("is written in the platform's words, without what a reader would not see", () => {
    const body = reviewCommentBody(review);
    expect(body).toContain("**QA: Änderungen verlangt**");
    expect(body).toContain("Die Spalte fehlt.");
    expect(body).not.toContain("versteckt");
    expect(body).toContain("- A1: nicht erfüllt");
    expect(body).toContain("- due_at ist nicht in der Migration");
    expect(body).toContain("Prüfung 12345678");
    expect(reviewCommentBody({ ...review, findings: Array.from({ length: 30 }, () => "x".repeat(900)) }).length).toBeLessThanOrEqual(4_000);
  });

  it("goes to the open pull request of the ticket's own branch, and nowhere else", async () => {
    const h = await setup((url, method) => (url.endsWith("/issues/7/comments") && method === "POST" ? json({ id: 1 }, 201) : null));
    const pull = (number: number, state: string, head: string) => h.db.prepare("INSERT INTO pull_requests (tenant_id, project_id, number, title, state, head_ref) VALUES ('owner', 'mnp', ?, 'PR', ?, ?)").bind(number, state, head).run();
    const link = (task: string, number: number) => h.db.prepare("INSERT INTO work_links (id, tenant_id, project_id, task_id, kind, ref, action, source) VALUES (?, 'owner', 'mnp', ?, 'pull_request', ?, 'ref', 'pr_title')").bind(`l-${number}`, task, String(number)).run();
    await pull(7, "open", "agent/MNP-1-due");
    await pull(8, "open", "patch-1");
    await pull(9, "closed", "agent/MNP-3");
    await link("task-1", 7);
    await link("task-2", 8);
    await link("task-3", 9);
    expect(await commentReview(h.env, review)).toEqual({ number: 7 });
    const sent = h.calls.filter((call) => call.method === "POST");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(`https://api.github.com/repos/${REPO}/issues/7/comments`);
    expect(JSON.parse(sent[0]!.body!).body).toContain("**QA: Änderungen verlangt**");
    // A pull request of a branch that is not the platform's, a closed one, a ticket without one, a review without a verdict: nothing.
    expect(await commentReview(h.env, { ...review, taskId: "task-2" })).toBeNull();
    expect(await commentReview(h.env, { ...review, taskId: "task-3" })).toBeNull();
    expect(await commentReview(h.env, { ...review, taskId: "task-9" })).toBeNull();
    expect(await commentReview(h.env, { ...review, verdict: null })).toBeNull();
    expect(h.calls.filter((call) => call.method === "POST")).toHaveLength(1);
  });

  it("never fails the review when GitHub refuses", async () => {
    const h = await setup(() => json({ message: "Forbidden" }, 403));
    await h.db.prepare("INSERT INTO pull_requests (tenant_id, project_id, number, title, state, head_ref) VALUES ('owner', 'mnp', 7, 'PR', 'open', 'agent/x')").run();
    await h.db.prepare("INSERT INTO work_links (id, tenant_id, project_id, task_id, kind, ref, action, source) VALUES ('l-7', 'owner', 'mnp', 'task-1', 'pull_request', '7', 'ref', 'pr_title')").run();
    expect(await commentReview(h.env, review)).toBeNull();
  });
});
