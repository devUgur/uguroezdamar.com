import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * L2 (local-developer-plan.md): at autonomy "max" a QA pass with a green run of the head commit finishes the ticket
 * without Ugur. The platform merges, closes the issue and marks the ticket done; anything less keeps waiting.
 */
afterEach(() => vi.unstubAllGlobals());

const HEAD = "5885f9994521de09bbf6d85d5d50513a3a6b8092";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function setup(level: "max" | "high", repo = "devUgur/mein-neues-projekt", files: unknown = [{ filename: ".markdownlint-cli2.jsonc" }]) {
  const agents = { get: () => ({ chat: async () => ({ accepted: true }), stop: async () => undefined }) };
  const h = apiHarness({ AGENTS: agents, AGENT_GITHUB_TOKEN: "test-token" });
  const calls: { method: string; url: string; body?: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ method: init?.method ?? "GET", url, body: init?.body ? String(init.body) : undefined });
    if (url.includes("/pulls?state=open")) return json([{ number: 7, head: { sha: HEAD, ref: "agent/markdownlint-config" }, base: { ref: "main" } }]);
    if (url.includes("/pulls/7/files")) return json(files, Array.isArray(files) ? 200 : 500);
    if (url.endsWith("/pulls/7/merge")) return json({ sha: "abcdef1234567890", merged: true });
    if (url.includes("/issues/")) return json({});
    return json({ message: "Not Found" }, 404);
  }));
  return { ...h, calls, level, repo };
}

async function qaPassed(h: ReturnType<typeof setup>, verifiedCommit = HEAD) {
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES ('mnp', 'owner', 'Mein neues Projekt', ?, 'active', 'main', 'pr-only')").bind(h.repo).run();
  await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'mnp', ?)").bind(h.level).run();
  const created = (await h.request("/api/tasks", { method: "POST", body: { title: "markdownlint-Konfiguration", description: "Lint", projectId: "mnp", acceptanceCriteria: "- läuft grün" } })).body as { id: string };
  await h.db.prepare("UPDATE tasks SET github_issue_number = 3 WHERE id = ?").bind(created.id).run();
  await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
  await h.request(`/api/tasks/${created.id}/delivery`, { method: "POST" });
  const step = () => h.db.prepare("SELECT step, thread_id FROM workflow_steps WHERE status IN ('running', 'waiting_approval') ORDER BY started_at DESC, rowid DESC").first<{ step: string; thread_id: string }>();
  const implement = await step();
  await h.db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES ('pr', 'owner', 'developer', ?, 'repo_open_pull_request', ?, 'approved')")
    .bind(implement!.thread_id, JSON.stringify({ args: { branch: "agent/markdownlint-config" } })).run();
  await h.db.prepare("INSERT INTO events (tenant_id, thread_id, type, data) VALUES ('owner', ?, 'code_verified', ?)").bind(implement!.thread_id, JSON.stringify({ way: "node", state: "passed", ref: "agent/markdownlint-config", commit: verifiedCommit })).run();
  await stepFinished(h.env as Env, { tenantId: "owner", threadId: implement!.thread_id, outcome: "done", output: "PR #7\nÜbergabe:\n- PR #7" });
  const qa = await step();
  await h.db.prepare("UPDATE task_reviews SET status = 'completed', verdict = 'pass', summary = 'ok' WHERE thread_id = ?").bind(qa!.thread_id).run();
  await stepFinished(h.env as Env, { tenantId: "owner", threadId: qa!.thread_id, outcome: "done", output: "{\"verdict\":\"pass\"}" });
  return created.id;
}

describe("finishing a ticket without Ugur", () => {
  it("merges the pull request of the verified head, closes the issue and marks the ticket done", async () => {
    const h = setup("max");
    const taskId = await qaPassed(h);
    const merge = h.calls.find((call) => call.url.endsWith("/pulls/7/merge"));
    expect(merge).toMatchObject({ method: "PUT" });
    expect(JSON.parse(merge?.body ?? "{}")).toEqual({ merge_method: "squash", sha: HEAD });
    expect(h.calls.some((call) => call.url.endsWith("/issues/3") && call.method === "PATCH")).toBe(true);
    expect(await h.db.prepare("SELECT status, completed_by FROM tasks WHERE id = ?").bind(taskId).first()).toMatchObject({ status: "done", completed_by: "qa" });
    expect(await h.db.prepare("SELECT status FROM workflow_runs WHERE task_id = ?").bind(taskId).first()).toMatchObject({ status: "done" });
  });

  it("leaves the acceptance to Ugur below autonomy max and says why", async () => {
    const h = setup("high");
    const taskId = await qaPassed(h);
    expect(h.calls.some((call) => call.url.includes("/merge"))).toBe(false);
    const run = await h.db.prepare("SELECT status, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ status: string; note: string }>();
    expect(run).toMatchObject({ status: "awaiting_acceptance" });
    expect(run?.note).toMatch(/^Wartet auf deinen Merge: QA bestanden\./);
    expect(run?.note).toContain("Betriebsart „Selbstständig“ (Stufe „max“, jetzt „high“)");
    expect(run?.note).toContain("Passt – mergen und weiter");
  });

  it("merges with Ugur's one click below autonomy max, with every other check still in place (03.12.2026)", async () => {
    const h = setup("high");
    const taskId = await qaPassed(h);
    expect((await h.request(`/api/tasks/${taskId}/delivery/complete`, { method: "POST" })).status).toBe(403);
    expect(h.calls.some((call) => call.url.includes("/merge"))).toBe(false);

    const accepted = await h.request(`/api/tasks/${taskId}/delivery/complete`, { method: "POST", headers: { "x-portal-scopes": "github:write", "x-portal-actor-name": encodeURIComponent("Ugur\n") } });
    expect(accepted.body).toMatchObject({ merged: true });
    expect(JSON.parse(h.calls.find((call) => call.url.endsWith("/pulls/7/merge"))?.body ?? "{}")).toEqual({ merge_method: "squash", sha: HEAD });
    const task = await h.db.prepare("SELECT status, completed_by, completion_note FROM tasks WHERE id = ?").bind(taskId).first<{ status: string; completed_by: string; completion_note: string }>();
    expect(task).toMatchObject({ status: "done", completed_by: "test" });
    // People read the name; the audit keeps the address the portal sent as the actor.
    expect(task?.completion_note).toContain("Nach bestandener QA von Ugur abgenommen und als #7 gemergt");
    expect(await h.db.prepare("SELECT status FROM workflow_runs WHERE task_id = ?").bind(taskId).first()).toMatchObject({ status: "done" });
  });

  it("takes Ugur's plain okay after a passed QA without a note, and asks for a reason only against the QA", async () => {
    const h = setup("high");
    const taskId = await qaPassed(h);
    expect((await h.request(`/api/tasks/${taskId}`, { method: "PATCH", body: { status: "done" } })).status).toBe(200);
    expect((await h.db.prepare("SELECT completion_note FROM tasks WHERE id = ?").bind(taskId).first<{ completion_note: string }>())?.completion_note).toBe("Nach bestandener QA von test abgenommen.");

    const other = (await h.request("/api/tasks", { method: "POST", body: { title: "Ohne QA", projectId: "mnp" } })).body as { id: string };
    await h.db.prepare("UPDATE tasks SET status = 'qa' WHERE id = ?").bind(other.id).run();
    const refused = await h.request(`/api/tasks/${other.id}`, { method: "PATCH", body: { status: "done" } });
    expect(refused.status).toBe(409);
    expect((refused.body as { error: string }).error).toContain("braucht die Abnahme eine Begründung");
    expect((await h.request(`/api/tasks/${other.id}`, { method: "PATCH", body: { status: "done", completionNote: "Von Hand geprüft, passt so." } })).status).toBe(200);
  });

  it("keeps the protected files with Ugur's click too, and says why it did not merge", async () => {
    const h = setup("high", undefined, [{ filename: ".github/workflows/lint.yml" }]);
    const taskId = await qaPassed(h);
    const accepted = await h.request(`/api/tasks/${taskId}/delivery/complete`, { method: "POST", headers: { "x-portal-scopes": "github:write" } });
    expect(accepted.body).toMatchObject({ merged: false, note: expect.stringContaining("Nicht gemergt: geschützte Dateien") });
    expect(h.calls.some((call) => call.url.endsWith("/merge"))).toBe(false);
  });

  it.each<[string, unknown, string]>([
    ["protected", [{ filename: "README.md" }, { filename: ".github/workflows/lint.yml" }], ".github/workflows/lint.yml"],
    ["moved", [{ filename: "alt.yml", previous_filename: ".github/workflows/lint.yml" }], ".github/workflows/lint.yml"],
    ["too many to list", Array.from({ length: 100 }, (_, index) => ({ filename: `f${index}.md` })), "nicht vollständig"],
    ["unreadable", { message: "boom" }, "nicht vollständig"],
  ])("leaves the merge to Ugur even at max when files are %s", async (_case, files, reason) => {
    const h = setup("max", undefined, files);
    const taskId = await qaPassed(h);
    expect(h.calls.some((call) => call.url.endsWith("/merge"))).toBe(false);
    const run = await h.db.prepare("SELECT status, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ status: string; note: string }>();
    expect(run?.status).toBe("awaiting_acceptance");
    expect(run?.note).toContain(reason);
  });

  it("does not merge when the run was of another commit or the repository is the platform's own", async () => {
    const moved = setup("max");
    await qaPassed(moved, "f".repeat(40));
    expect(moved.calls.some((call) => call.url.includes("/merge"))).toBe(false);

    const own = setup("max", "devUgur/uguroezdamar.com");
    const taskId = await qaPassed(own);
    expect(own.calls.some((call) => call.url.includes("/merge"))).toBe(false);
    expect((await own.db.prepare("SELECT note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ note: string }>())?.note).toContain("Repository der Plattform");
  });

  it("takes a pull request it already merged as done, without merging again", async () => {
    // The step stopped between the merge and the ticket's update: GitHub has no open pull request any more.
    const h = setup("max");
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      h.calls.push({ method: init?.method ?? "GET", url });
      if (url.includes("/pulls?state=open")) return json([]);
      if (url.includes("/pulls?state=closed")) return json([{ number: 7, head: { sha: HEAD, ref: "agent/markdownlint-config" }, base: { ref: "main" }, merged_at: "2026-11-30T10:00:00Z", merge_commit_sha: "abcdef1234567890" }]);
      if (url.includes("/issues/")) return json({});
      return json({ message: "Not Found" }, 404);
    }));
    const taskId = await qaPassed(h);
    expect(h.calls.some((call) => call.url.includes("/merge"))).toBe(false);
    expect(await h.db.prepare("SELECT status, completion_note FROM tasks WHERE id = ?").bind(taskId).first()).toMatchObject({ status: "done", completion_note: expect.stringContaining("#7") });
    expect(await h.db.prepare("SELECT status FROM workflow_runs WHERE task_id = ?").bind(taskId).first()).toMatchObject({ status: "done" });
  });

  it("does not take a merged pull request of another commit as done", async () => {
    const h = setup("max");
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/pulls?state=open")) return json([]);
      if (url.includes("/pulls?state=closed")) return json([{ number: 7, head: { sha: "f".repeat(40), ref: "agent/markdownlint-config" }, base: { ref: "main" }, merged_at: "2026-11-30T10:00:00Z", merge_commit_sha: "abcdef1234567890" }]);
      return json({ message: "Not Found" }, 404);
    }));
    const taskId = await qaPassed(h);
    expect(await h.db.prepare("SELECT status FROM workflow_runs WHERE task_id = ?").bind(taskId).first()).toMatchObject({ status: "awaiting_acceptance" });
  });
});
