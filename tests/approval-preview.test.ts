import { describe, expect, it } from "vitest";
import { approvalPreview } from "../apps/api/src/approval-preview.ts";
import { describeApproval } from "../apps/api/src/approvals.ts";
import { openApprovalFor } from "../apps/api/src/runtime/thread-runtime.ts";
import { commitWaitingFor } from "../apps/api/src/tools/github.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** Durchstich D3: Ugur decides an approval in the office inbox, seeing what it would change. */
describe("previews of approvals", () => {
  it("shows a commit's files with the start of their content and a pull request's text", () => {
    const content = Array.from({ length: 60 }, (_, index) => `Zeile ${index + 1}`).join("\n");
    const commit = approvalPreview("repo_commit_files", JSON.stringify({ projectId: "p", args: { branch: "agent/x", message: "Konfiguration", files: [{ path: "a.md", content }, { path: "alt.md", delete: true }] } }));
    expect(commit.projectId).toBe("p");
    expect(commit.preview).toMatchObject({ kind: "files", branch: "agent/x", message: "Konfiguration" });
    const files = commit.preview?.kind === "files" ? commit.preview.files : [];
    expect(files[0]).toMatchObject({ path: "a.md", lines: 60, delete: false });
    expect(files[0]?.excerpt.split("\n")).toHaveLength(40);
    expect(files[1]).toMatchObject({ path: "alt.md", delete: true });
    expect(approvalPreview("repo_open_pull_request", JSON.stringify({ args: { branch: "agent/x", title: "CI", body: "Fügt CI hinzu" } })).preview).toEqual({ kind: "pull_request", branch: "agent/x", title: "CI", body: "Fügt CI hinzu" });
    expect(approvalPreview("repo_create", "kaputt")).toEqual({ projectId: null, repo: null, preview: null });
  });

  it("comes with every pending approval the API lists", async () => {
    const { request, db } = apiHarness();
    await db.prepare("INSERT INTO tasks (id, tenant_id, project_id, title, status) VALUES ('k1', 'owner', 'uguroezdamar', 'Severity', 'in_progress')").run();
    await db.prepare("INSERT INTO threads (id, tenant_id, agent_id, project_id, title, created_by, seat_id) VALUES ('t1', 'owner', 'developer', 'uguroezdamar', 'x', 'test', 'node:pc')").run();
    await db
      .prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, task_id, action, details, status) VALUES ('11111111-1111-4111-8111-111111111111', 'owner', 'developer', 't1', 'k1', 'repo_commit_files', ?, 'pending')")
      .bind(JSON.stringify({ projectId: "mein-neues-projekt", repo: "ugur/neu", args: { branch: "agent/a", message: "m", files: [{ path: "README.md", content: "# Titel" }] } }))
      .run();
    const [approval] = (await request("/api/approvals")).body as { projectId: string; repo: string; taskId: string; seatId: string; preview: { kind: string; files: { path: string }[] } }[];
    expect(approval).toMatchObject({ projectId: "mein-neues-projekt", repo: "ugur/neu", taskId: "k1", seatId: "node:pc" });
    expect(approval?.preview.files.map((file) => file.path)).toEqual(["README.md"]);
  });

  it("gives a conversation asking the same again its open approval, not a second card", async () => {
    const { db, env } = apiHarness();
    const args = { branch: "agent/UGR-1-x", title: "UGR-1: Notiz", body: "Was" };
    await db
      .prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES ('ap-open', 'owner', 'developer', 't1', 'repo_open_pull_request', ?, 'pending')")
      .bind(JSON.stringify({ projectId: "p", args }))
      .run();
    // The same arguments in another order are the same call.
    expect(await openApprovalFor(env as never, "owner", "t1", "repo_open_pull_request", { body: "Was", title: "UGR-1: Notiz", branch: "agent/UGR-1-x" })).toBe("ap-open");
    expect(await openApprovalFor(env as never, "owner", "t1", "repo_open_pull_request", { ...args, title: "anders" })).toBeNull();
    expect(await openApprovalFor(env as never, "owner", "t2", "repo_open_pull_request", args)).toBeNull();
    await db.prepare("UPDATE approvals SET status = 'approved' WHERE id = 'ap-open'").run();
    expect(await openApprovalFor(env as never, "owner", "t1", "repo_open_pull_request", args)).toBeNull();
  });

  it("knows when a commit waiting for approval will create the branch a pull request needs", async () => {
    const { db, env } = apiHarness();
    await db
      .prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES ('ap-commit', 'owner', 'developer', 't1', 'repo_commit_files', ?, 'pending')")
      .bind(JSON.stringify({ projectId: "p", args: { branch: "agent/a", message: "m", files: [] } }))
      .run();
    expect(await commitWaitingFor(env as never, "owner", "t1", "agent/a")).toBe(true);
    expect(await commitWaitingFor(env as never, "owner", "t1", "agent/b")).toBe(false);
    expect(await commitWaitingFor(env as never, "owner", undefined, "agent/a")).toBe(false);
  });

  it("names the branch a pull request really goes to", () => {
    const args = { branch: "agent/x", title: "CI" };
    expect(describeApproval("repo_open_pull_request", args, { writeMode: "pr-only", defaultBranch: "main" }).summary).toBe("Pull Request agent/x → main: „CI“");
    expect(describeApproval("repo_open_pull_request", args, { writeMode: "dev-first", defaultBranch: "main" }).summary).toBe("Pull Request agent/x → dev: „CI“");
    expect(describeApproval("repo_open_pull_request", { branch: "dev", title: "Release" }, { writeMode: "dev-first", defaultBranch: "main" }).risk).toBe("release");
  });
});
