import { recordModelCall } from "../apps/api/src/usage/ledger.ts";
import { describe, expect, it } from "vitest";
import { runMaintenance } from "../apps/api/src/maintenance.ts";
import { budgetBlock, DEFAULT_LIMITS, effectiveLimits, stops } from "../apps/api/src/work/limits.ts";
import { continueSprint } from "../apps/api/src/workflow/engine.ts";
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
  recordModelCall(h.env, { tenantId: "owner", projectId, taskId: taskId ?? undefined, provider: "test", model: "test", status: "ok", costUsd: usd });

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

  it("does not count a ticket whose step waits for Ugur's approval (07.12.2026: three approvals held the whole team)", async () => {
    const h = setup();
    await secondProject(h);
    expect((await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { maxParallel: 1, version: 0 } })).status).toBe(200);
    const waiting = await readyTask(h);
    expect((await start(h, waiting)).status).toBe(202);
    const other = await readyTask(h, "zwei");
    expect((await start(h, other)).body).toMatchObject({ error: expect.stringContaining("Obergrenze 1") });

    await h.db.prepare("UPDATE workflow_steps SET status = 'waiting_approval' WHERE run_id = (SELECT id FROM workflow_runs WHERE task_id = ?)").bind(waiting).run();
    expect((await start(h, other)).status).toBe(202);
    const view = (await h.request("/api/limits", { headers: h.owner })).body as { today: { runningTickets: number } };
    expect(view.today.runningTickets).toBe(1);
  });
});

describe("tickets side by side by their areas (ADR 0058, B5)", () => {
  const withAreas = async (h: Harness, areas: string[]) => {
    const id = await readyTask(h);
    await h.db.prepare("UPDATE tasks SET areas = ? WHERE id = ?").bind(JSON.stringify(areas), id).run();
    return id;
  };

  it("runs tickets of one project together when their areas are apart, and keeps an overlapping one ready", async () => {
    const h = setup();
    const api = await withAreas(h, ["apps/api/src/work"]);
    const office = await withAreas(h, ["apps/office"]);
    const overlap = await withAreas(h, ["apps/api/src/work/limits.ts"]);
    expect((await start(h, api)).status).toBe(202);
    expect((await start(h, office)).status).toBe(202);
    const refused = await start(h, overlap);
    expect(refused.status).toBe(409);
    expect((refused.body as { error: string }).error).toContain("dieselben Bereiche");
    expect(await statusOf(h, overlap)).toBe("ready");
  });

  it("lets a ticket without areas run only alone, as before", async () => {
    const h = setup();
    expect((await start(h, await withAreas(h, ["apps/office"]))).status).toBe(202);
    expect((await start(h, await readyTask(h))).status).toBe(429);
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
    expect(await budgetBlock(h.env, "owner", "uguroezdamar", taskId)).toMatchObject({ scope: "ticket", limitUsd: 2, freeOnly: false });
    // Another ticket of the project is not affected by this ticket's cost.
    expect(await budgetBlock(h.env, "owner", "uguroezdamar", await readyTask(h))).toBeNull();

    await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { projectId: "uguroezdamar", dailyUsd: 2, ticketUsd: 5, version: 0 } });
    expect(await budgetBlock(h.env, "owner", "uguroezdamar", taskId)).toMatchObject({ scope: "project", limitUsd: 2, freeOnly: true });
    expect(await budgetBlock(h.env, "owner", null)).toBeNull();

    await spend(h, 8, "anderes");
    expect(await budgetBlock(h.env, "owner", null)).toMatchObject({ scope: "tenant", limitUsd: 10, freeOnly: true, message: expect.stringContaining("Tagesbudget für alle Projekte") });
    // Yesterday's cost does not count.
    await h.db.prepare("UPDATE usage_daily SET day = '2026-01-01'").run();
    expect(await budgetBlock(h.env, "owner", null)).toBeNull();
  });

  it("starts a ticket on a used-up day, where only free models work on it", async () => {
    const h = setup();
    const taskId = await readyTask(h);
    await spend(h, 12);
    expect(await budgetBlock(h.env, "owner", "uguroezdamar", taskId)).toMatchObject({ scope: "tenant", freeOnly: true });
    expect(stops(await budgetBlock(h.env, "owner", "uguroezdamar", taskId))).toBeNull();
    expect((await start(h, taskId)).status).toBe(202);
  });

  it("starts no ticket at its own limit, and the sprint goes on by itself when there is room again", async () => {
    const h = setup();
    await h.db.prepare("INSERT INTO sprints (id, tenant_id, project_id, name, status, starts_at) VALUES ('s1', 'owner', 'uguroezdamar', 'Sprint 1', 'active', unixepoch())").run();
    const taskId = await readyTask(h, "uguroezdamar", "s1");
    await spend(h, 2.5, "uguroezdamar", taskId);
    expect((await start(h, taskId)).status).toBe(429);
    expect(await runMaintenance(h.env)).toMatchObject({ startedTickets: 0 });
    expect(await statusOf(h, taskId)).toBe("ready");

    await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { ticketUsd: 5, version: 0 } });
    expect(await runMaintenance(h.env)).toMatchObject({ startedTickets: 1 });
    expect(await statusOf(h, taskId)).toBe("in_progress");
    expect(h.chats).toHaveLength(1);
  });
});

describe("a sprint from its start to the next one", () => {
  const S1 = "11111111-1111-4111-8111-111111111111";
  const S2 = "22222222-2222-4222-8222-222222222222";
  const S3 = "33333333-3333-4333-8333-333333333333";
  const sprint = (h: Harness, id: string, name: string, seconds: number) =>
    h.db.prepare("INSERT INTO sprints (id, tenant_id, project_id, name, goal, status, created_at) VALUES (?, 'owner', 'uguroezdamar', ?, 'Ein Ziel', 'planned', unixepoch() + ?)").bind(id, name, seconds).run();
  async function ticket(h: Harness, sprintId: string, parentId: string | null = null) {
    const created = (await h.request("/api/tasks", { method: "POST", body: { title: `Ticket ${crypto.randomUUID().slice(0, 4)}`, projectId: "uguroezdamar" } })).body as { id: string };
    await h.db.prepare("UPDATE tasks SET sprint_id = ?, parent_id = ?, status = 'backlog' WHERE id = ?").bind(sprintId, parentId, created.id).run();
    return created.id;
  }
  const sprintStatus = async (h: Harness, id: string) => (await h.db.prepare("SELECT status FROM sprints WHERE id = ?").bind(id).first<{ status: string }>())?.status;
  const finish = (h: Harness, ...ids: string[]) =>
    Promise.all(ids.flatMap((id) => [h.db.prepare("UPDATE tasks SET status = 'done' WHERE id = ?").bind(id).run(), h.db.prepare("UPDATE workflow_runs SET status = 'done' WHERE task_id = ?").bind(id).run()]));

  it("starts its work with the sprint, runs side by side what the limits allow, and keeps a dependent ticket back", async () => {
    const h = setup();
    await sprint(h, S1, "Sprint 1", 0);
    const [a, b, c] = [await ticket(h, S1), await ticket(h, S1), await ticket(h, S1)];
    await h.db.prepare("INSERT INTO task_dependencies (tenant_id, task_id, depends_on) VALUES ('owner', ?, ?)").bind(c, a).run();

    // One ticket per project is the default: the sprint runs one after the other.
    expect((await h.request(`/api/sprints/${S1}`, { method: "PATCH", headers: h.owner, body: { status: "active" } })).status).toBe(200);
    expect(await Promise.all([a, b, c].map((id) => statusOf(h, id)))).toEqual(["in_progress", "ready", "ready"]);

    // The owner allows two in this project: the second seat takes the next ticket of the same sprint, while the one
    // that builds on unfinished work waits.
    await h.request("/api/limits", { method: "PUT", headers: h.owner, body: { projectId: "uguroezdamar", maxParallel: 2, version: 0 } });
    expect(await continueSprint(h.env, "owner", S1)).toBe(b);
    expect(await Promise.all([a, b, c].map((id) => statusOf(h, id)))).toEqual(["in_progress", "in_progress", "ready"]);
    expect(h.chats).toHaveLength(2);

    // A ticket that waits for the owner holds only what depends on it (masterplan R1, 06.12.2026): c builds on a,
    // which is done, so it starts while b waits.
    await finish(h, a);
    await h.db.prepare("UPDATE workflow_runs SET status = 'waiting_owner' WHERE task_id = ?").bind(b).run();
    expect(await continueSprint(h.env, "owner", S1)).toBe(c);
    expect(await statusOf(h, c)).toBe("in_progress");
  });

  it("finishes by itself and starts the next sprint of an approved plan, not one drawn up by hand", async () => {
    const h = setup();
    const plan = (await h.request("/api/tasks", { method: "POST", body: { title: "Vorhaben", projectId: "uguroezdamar" } })).body as { id: string };
    await h.db.prepare("UPDATE tasks SET kind = 'initiative' WHERE id = ?").bind(plan.id).run();
    await h.db.prepare("INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES ('p1', 'owner', ?, 'uguroezdamar', 'planning', 'done', 'plan', 'owner')").bind(plan.id).run();
    // Three sprints wait: one by hand (older), two of the plan.
    await sprint(h, S3, "Von Hand", -60);
    await sprint(h, S1, "Plan 1", 0);
    await sprint(h, S2, "Plan 2", 60);
    const byHand = await ticket(h, S3);
    const first = await ticket(h, S1, plan.id);
    const second = await ticket(h, S2, plan.id);

    await h.request(`/api/sprints/${S1}`, { method: "PATCH", headers: h.owner, body: { status: "active" } });
    expect(await statusOf(h, first)).toBe("in_progress");
    // Work is left: the sprint stays open.
    expect(await continueSprint(h.env, "owner", S1)).toBeNull();
    expect(await sprintStatus(h, S1)).toBe("active");

    await finish(h, first);
    await continueSprint(h.env, "owner", S1);
    // The plan's sprint ends in a review first (ADR 0059, Z4); going on without a change starts the next one.
    expect(await h.db.prepare("SELECT kind, status FROM workflow_runs WHERE task_id = ? AND kind = 'review'").bind(plan.id).first()).toEqual({ kind: "review", status: "running" });
    expect([await sprintStatus(h, S1), await sprintStatus(h, S2)]).toEqual(["done", "planned"]);
    await h.db.prepare("UPDATE workflow_runs SET status = 'awaiting_acceptance' WHERE task_id = ? AND kind = 'review'").bind(plan.id).run();
    expect((await h.request(`/api/initiatives/${plan.id}/review/skip`, { method: "POST", headers: h.owner })).status).toBe(200);
    expect([await sprintStatus(h, S1), await sprintStatus(h, S2), await sprintStatus(h, S3)]).toEqual(["done", "active", "planned"]);
    expect([await statusOf(h, second), await statusOf(h, byHand)]).toEqual(["in_progress", "backlog"]);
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
