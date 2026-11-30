import { describe, expect, it } from "vitest";
import { runMaintenance } from "../apps/api/src/maintenance.ts";
import { budgetBlock, DEFAULT_LIMITS, effectiveLimits } from "../apps/api/src/work/limits.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Phase 1 of the office master plan: the owner's limits. A full team or a used-up budget starts no further ticket,
 * and a sprint that had to wait goes on by itself once there is room again.
 */
function setup() {
  const chats: string[] = [];
  const agents = { get: () => ({ chat: async (input: { text: string }) => { chats.push(input.text); return { accepted: true }; }, stop: async () => undefined }) };
  const h = apiHarness({ AGENTS: agents });
  return { ...h, chats, owner: { "x-portal-scopes": "organization:write" } };
}

type Harness = ReturnType<typeof setup>;

async function secondProject(h: Harness) {
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status) VALUES ('zwei', 'owner', 'Zwei', 'devUgur/zwei', 'active')").run();
}

async function readyTask(h: Harness, projectId = "uguroezdamar", sprintId: string | null = null) {
  const created = (await h.request("/api/tasks", { method: "POST", body: { title: `Ticket ${crypto.randomUUID().slice(0, 4)}`, projectId } })).body as { id: string };
  await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
  if (sprintId) await h.db.prepare("UPDATE tasks SET sprint_id = ? WHERE id = ?").bind(sprintId, created.id).run();
  return created.id;
}

const start = (h: Harness, taskId: string) => h.request(`/api/tasks/${taskId}/delivery`, { method: "POST" });
const statusOf = async (h: Harness, taskId: string) => (await h.db.prepare("SELECT status FROM tasks WHERE id = ?").bind(taskId).first<{ status: string }>())?.status;
const spend = (h: Harness, usd: number, projectId = "uguroezdamar", taskId: string | null = null) =>
  h.db.prepare("INSERT INTO model_calls (tenant_id, project_id, task_id, provider, model, status, cost_usd, ts) VALUES ('owner', ?, ?, 'test', 'test', 'ok', ?, ?)").bind(projectId, taskId, usd, Date.now()).run();

describe("how many tickets the team implements at once", () => {
  it("keeps a project to one ticket and the team to its overall limit, and leaves a refused ticket ready", async () => {
    const h = setup();
    await secondProject(h);
    const first = await readyTask(h);
    const second = await readyTask(h);
    expect((await start(h, first)).status).toBe(202);

    const refused = await start(h, second);
    expect(refused.status).toBe(429);
    expect((refused.body as { error: string }).error).toContain("In diesem Projekt läuft schon ein Ticket");
    expect(await statusOf(h, second)).toBe("ready");

    // Another project still has room, until the overall limit is reached.
    const other = await readyTask(h, "zwei");
    expect((await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { maxParallel: 1, version: 0 } })).status).toBe(200);
    expect((await start(h, other)).body).toMatchObject({ error: expect.stringContaining("Obergrenze 1") });
    const view = (await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { maxParallel: 3, version: 1 } })).body as { today: { runningTickets: number } };
    expect(view.today.runningTickets).toBe(1);
    expect((await start(h, other)).status).toBe(202);

    // The owner allows two tickets in the first project.
    expect((await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { projectId: "uguroezdamar", maxParallel: 2, version: 0 } })).status).toBe(200);
    expect((await start(h, second)).status).toBe(202);
  });
});

describe("money limits", () => {
  it("applies the defaults, lets a project and a ticket limit override them, and names the limit that is used up", async () => {
    const h = setup();
    expect(await effectiveLimits(h.env, "owner", "uguroezdamar")).toEqual({
      tenantDailyUsd: DEFAULT_LIMITS.tenant.dailyUsd,
      projectDailyUsd: null,
      ticketUsd: DEFAULT_LIMITS.tenant.ticketUsd,
      tenantParallel: DEFAULT_LIMITS.tenant.maxParallel,
      projectParallel: DEFAULT_LIMITS.project.maxParallel,
    });
    const taskId = await readyTask(h);
    expect(await budgetBlock(h.env, "owner", "uguroezdamar", taskId)).toBeNull();

    await spend(h, 2.5, "uguroezdamar", taskId);
    expect(await budgetBlock(h.env, "owner", "uguroezdamar", taskId)).toMatchObject({ scope: "ticket", limitUsd: 2 });
    // Another ticket of the project is not affected by this ticket's cost.
    expect(await budgetBlock(h.env, "owner", "uguroezdamar", await readyTask(h))).toBeNull();

    await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { projectId: "uguroezdamar", dailyUsd: 2, ticketUsd: 5, version: 0 } });
    expect(await budgetBlock(h.env, "owner", "uguroezdamar", taskId)).toMatchObject({ scope: "project", limitUsd: 2 });
    expect(await budgetBlock(h.env, "owner", null)).toBeNull();

    await spend(h, 8, "anderes");
    expect(await budgetBlock(h.env, "owner", null)).toMatchObject({ scope: "tenant", limitUsd: 10, message: expect.stringContaining("Tagesbudget für alle Projekte") });
    // Yesterday's cost does not count.
    await h.db.prepare("UPDATE model_calls SET ts = ts - 2 * 86400 * 1000").run();
    expect(await budgetBlock(h.env, "owner", null)).toBeNull();
  });

  it("starts no ticket on a used-up budget, and the sprint goes on by itself when there is room again", async () => {
    const h = setup();
    await h.db.prepare("INSERT INTO sprints (id, tenant_id, project_id, name, status, starts_at) VALUES ('s1', 'owner', 'uguroezdamar', 'Sprint 1', 'active', unixepoch())").run();
    const taskId = await readyTask(h, "uguroezdamar", "s1");
    await spend(h, 12);
    expect((await start(h, taskId)).status).toBe(429);
    expect(await runMaintenance(h.env)).toMatchObject({ startedTickets: 0 });
    expect(await statusOf(h, taskId)).toBe("ready");

    await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { dailyUsd: 50, version: 0 } });
    expect(await runMaintenance(h.env)).toMatchObject({ startedTickets: 1 });
    expect(await statusOf(h, taskId)).toBe("in_progress");
    expect(h.chats).toHaveLength(1);
  });
});

describe("changing the limits", () => {
  it("is the owner's, checks the values and the version, and records the change", async () => {
    const h = setup();
    expect((await h.request("/api/limits", { method: "PUT", body: { dailyUsd: 5, version: 0 } })).status).toBe(403);
    expect((await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { dailyUsd: -1, version: 0 } })).status).toBe(400);
    expect((await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { maxParallel: 0, version: 0 } })).status).toBe(400);
    expect((await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { projectId: "gibt-es-nicht", dailyUsd: 1, version: 0 } })).status).toBe(404);

    const saved = await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { dailyUsd: 5, ticketUsd: 1, maxParallel: 2, version: 0 } });
    expect(saved.body).toMatchObject({ tenant: { dailyUsd: 5, ticketUsd: 1, maxParallel: 2, version: 1 } });
    expect((await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { dailyUsd: 6, version: 0 } })).status).toBe(409);
    // Empty values go back to the defaults.
    expect((await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { version: 1 } })).body).toMatchObject({ tenant: { dailyUsd: null, ticketUsd: null, maxParallel: null, version: 2 } });
    expect((await h.request("/api/limits")).body).toMatchObject({ defaults: { tenant: { dailyUsd: 10 } }, projects: [] });
    expect((await h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'limits_changed'").first<{ n: number }>())?.n).toBe(2);
  });
});
