import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** Durchstich D2: after Ugur approves the plan, the backlog appears in the repository as GitHub issues. */
afterEach(() => vi.unstubAllGlobals());

async function plannedInitiative(extra: Record<string, unknown> = {}) {
  const agents = { get: () => ({ chat: async () => ({ accepted: true }), stop: async () => undefined }) };
  const harness = apiHarness({ AGENTS: agents, ...extra });
  const { request, env, db } = harness;
  const created = await request("/api/initiatives", { method: "POST", body: { projectId: "uguroezdamar", title: "Footer", brief: "Der Footer soll Impressum und Datenschutz verlinken." } });
  const initiativeId = (created.body as { initiativeId: string }).initiativeId;
  const open = () => db.prepare("SELECT thread_id FROM workflow_steps WHERE status = 'running' ORDER BY started_at DESC, rowid DESC").first<{ thread_id: string }>();
  const done = async (output: string) => stepFinished(env, { tenantId: "owner", threadId: (await open())!.thread_id, outcome: "done", output });
  await done("Ziel klar.\nÜbergabe:\n- klar");
  const context: ToolContext = { env, tenantId: "owner", agentId: "product-owner", threadId: "t", projectId: "uguroezdamar", repo: "devUgur/uguroezdamar.com", taskId: initiativeId, budget: new SubrequestBudget() };
  const create = toolByName("task_create")!;
  const epic = (await create.run({ kind: "epic", title: "Rechtliches", acceptanceCriteria: "Links vorhanden" }, context)) as { id: string };
  const imprint = (await create.run({ kind: "story", parentId: epic.id, title: "Impressum verlinken", acceptanceCriteria: "Link im Footer\nÖffnet /impressum", role: "developer" }, context)) as { id: string };
  const privacy = (await create.run({ kind: "story", parentId: epic.id, title: "Datenschutz verlinken", acceptanceCriteria: "Link im Footer", role: "developer" }, context)) as { id: string };
  await toolByName("sprint_propose")!.run({ name: "Sprint 1", goal: "Footer komplett", taskIds: [imprint.id, privacy.id] }, context);
  await done("Plan fertig.\nÜbergabe:\n- freigeben");
  return { ...harness, initiativeId, epic, imprint, privacy };
}

describe("publishing the approved backlog", () => {
  it("creates one issue per ticket, epics first, with the acceptance criteria", async () => {
    const posted: { url: string; body: { title: string; body: string } }[] = [];
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.endsWith("/issues") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { title: string; body: string };
        posted.push({ url, body });
        return Response.json({ number: posted.length, html_url: `https://github.com/devUgur/uguroezdamar.com/issues/${posted.length}`, state: "open", updated_at: new Date().toISOString() });
      }
      return new Response("unexpected", { status: 500 });
    });
    const { request, db, initiativeId, imprint } = await plannedInitiative({ AGENT_GITHUB_TOKEN: "test-token" });
    const approved = (await request(`/api/initiatives/${initiativeId}/approve`, { method: "POST" })).body as { started: string; issues: { synced: number; failed: number } };
    expect(approved.issues).toEqual({ synced: 3, failed: 0 });
    expect(posted.map((entry) => entry.body.title)).toEqual(["Rechtliches", "Impressum verlinken", "Datenschutz verlinken"]);
    expect(posted[1]?.body.body).toContain("### Abnahmekriterien");
    expect(posted[1]?.body.body).toContain("Öffnet /impressum");
    expect(await db.prepare("SELECT github_issue_number FROM tasks WHERE id = ?").bind(imprint.id).first()).toEqual({ github_issue_number: 2 });
    expect(approved.started).toBe(imprint.id);
  });

  it("starts the sprint even when GitHub cannot be reached, and says so", async () => {
    const { request, db, env, initiativeId, imprint } = await plannedInitiative();
    const approved = (await request(`/api/initiatives/${initiativeId}/approve`, { method: "POST" })).body as { started: string; issues: { synced: number; failed: number } };
    expect(approved.issues).toEqual({ synced: 0, failed: 3 });
    expect(approved.started).toBe(imprint.id);
    const failures = await db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'github_issue_sync_failed'").first<{ n: number }>();
    expect(Number(failures?.n)).toBe(3);

    // Once GitHub accepts, the owner publishes the tickets that still have no issue.
    let next = 6;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      if (!(String(input).endsWith("/issues") && init?.method === "POST")) return new Response("unexpected", { status: 500 });
      next += 1;
      return Response.json({ number: next, html_url: `https://github.com/devUgur/uguroezdamar.com/issues/${next}`, state: "open", updated_at: new Date().toISOString() });
    });
    (env as { AGENT_GITHUB_TOKEN?: string }).AGENT_GITHUB_TOKEN = "test-token";
    expect((await request(`/api/initiatives/${initiativeId}/publish`, { method: "POST" })).status).toBe(403);
    const published = await request(`/api/initiatives/${initiativeId}/publish`, { method: "POST", headers: { "x-portal-scopes": "github:write" } });
    expect(published.body).toEqual({ synced: 3, failed: 0 });
  });
});
