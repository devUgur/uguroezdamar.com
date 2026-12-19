import { describe, expect, it } from "vitest";
import { startRun } from "../apps/api/src/usage/ledger.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** Efficiency plan E13: what was recorded about a ticket in six tables, as one list. */
describe("the timeline of a ticket", () => {
  it("lists status changes, runs with cost, verdicts, held-back actions and links, oldest first", async () => {
    const { request, env, db } = apiHarness();
    const task = (await request("/api/tasks", { method: "POST", body: { title: "Footer verlinken", description: "Impressum fehlt", projectId: "uguroezdamar" } })).body as { id: string };
    await request(`/api/tasks/${task.id}`, { method: "PATCH", body: { status: "ready" } });
    await db.prepare("UPDATE task_transitions SET at = 1700000000 WHERE task_id = ?").bind(task.id).run();

    await startRun(env, { id: "run-1", tenantId: "owner", agentId: "developer", taskId: task.id, kind: "task", startedAt: 1_700_000_100_000 });
    await db.prepare("UPDATE runs SET status = 'done', steps = 7, cost_usd = 0.12, ended_at = 1700000300000 WHERE id = 'run-1'").run();
    await db.prepare("INSERT INTO policy_decisions (tenant_id, run_id, agent_id, tool, action_class, level, decision, reason, policy_version, ts) VALUES ('owner', 'run-1', 'developer', 'repo_open_pull_request', 'pr', 'L2', 'approve', 'Pull Requests brauchen deine Freigabe.', 'v1', 1700000150000), ('owner', 'run-1', 'developer', 'repo_read_file', 'read', 'L2', 'allow', 'Lesen ist frei.', 'v1', 1700000120000)").run();
    await db.prepare("INSERT INTO work_links (id, tenant_id, task_id, project_id, kind, ref, action, source, created_at) VALUES ('l-1', 'owner', ?, 'uguroezdamar', 'pull_request', '42', 'ref', 'agent', 1700000250), ('l-2', 'owner', ?, 'uguroezdamar', 'commit', 'abc1234', 'ref', 'trailer', 1700000200)").bind(task.id, task.id).run();
    await db.prepare("INSERT INTO pull_requests (tenant_id, project_id, number, title, state, url) VALUES ('owner', 'uguroezdamar', 42, 'Impressum', 'merged', 'https://example.test/pull/42')").run();

    const read = await request(`/api/tasks/${task.id}/timeline`);
    expect(read.status).toBe(200);
    const entries = read.body as { kind: string; at: number }[];
    expect(entries.map((entry) => entry.kind)).toEqual(["status", "run", "rule", "link", "link"]);
    expect(entries[0]).toMatchObject({ from: "backlog", to: "ready", source: "owner", at: 1_700_000_000_000 });
    expect(entries[1]).toMatchObject({ runId: "run-1", agentId: "developer", status: "done", steps: 7, costUsd: 0.12 });
    // What a rule let through is left out; what it held back for the owner stands.
    expect(entries[2]).toMatchObject({ decision: "approve", tool: "repo_open_pull_request" });
    expect(entries[3]).toMatchObject({ link: "commit", ref: "abc1234", title: null });
    expect(entries[4]).toMatchObject({ link: "pull_request", ref: "42", title: "Impressum", state: "merged", url: "https://example.test/pull/42" });

    expect((await request("/api/tasks/00000000-0000-4000-8000-000000000000/timeline")).status).toBe(404);
  });
});
