import { describe, expect, it } from "vitest";
import { clockWork } from "../apps/api/src/maintenance.ts";
import { decide, OWNER_GRACE_SECONDS } from "../apps/api/src/work/autopilot-plan.ts";
import type { Situation } from "../apps/api/src/work/situation.ts";
import { cancelWorkflow } from "../apps/api/src/workflow/engine.ts";
import { ORPHAN_QUIET_SECONDS, releaseOrphanTickets } from "../apps/api/src/workflow/orphans.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Step 0 of the plan of 06.12.2026: the agents sat idle in projects with the autopilot on. On dev, tickets whose flow
 * Ugur had cancelled still stood in QA. The situation counted them as work in progress, offered no ticket to start and
 * no initiative to plan, and the autopilot reported "Es läuft, was laufen kann". Where a flow did wait for Ugur, the
 * situation said only "Hängt an einer Entscheidung oder einem Fehler", not which.
 */
const OWNER = { actor: "ugur@example.com", tenantId: "owner", scopes: ["organization:write", "github:write"], name: "Ugur" };

async function project() {
  const h = apiHarness({});
  await h.db.exec(`
    INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode, visibility) VALUES ('shop', 'owner', 'Shop', 'devUgur/shop', 'active', 'main', 'pr-only', 'private');
    INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'shop', 'high');
    UPDATE projects SET goal_at = unixepoch() WHERE id = 'shop';
    UPDATE projects SET status = 'archived' WHERE id = 'uguroezdamar';
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('ready', 'owner', 'shop', 'Warenkorb', 'ready', 'task');
  `);
  return h;
}
type Harness = Awaited<ReturnType<typeof project>>;
const situation = async (h: Harness) => (await h.request("/api/situation?project=shop")).body as Situation;
const statusOf = async (h: Harness, id: string) => (await h.db.one<{ status: string }>(`SELECT status FROM tasks WHERE id = '${id}'`))?.status;

describe("work that only looks busy", () => {
  it("sends a cancelled ticket back to the backlog, so the project's next ticket can start", async () => {
    const h = await project();
    await h.db.exec(`
      INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('test', 'owner', 'shop', 'Test', 'qa', 'task');
      INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES ('wr', 'owner', 'test', 'shop', 'delivery', 'running', 'qa', 'test');
    `);
    expect((await situation(h)).projects[0]?.next.map((step) => step.kind)).not.toContain("start_task");

    await cancelWorkflow(h.env, OWNER, "test");

    expect(await statusOf(h, "test")).toBe("backlog");
    const log = await h.db.one<{ from_status: string; to_status: string; reason: string }>("SELECT from_status, to_status, reason FROM task_transitions WHERE task_id = 'test'");
    expect(log).toMatchObject({ from_status: "qa", to_status: "backlog", reason: "Ablauf abgebrochen" });
    expect((await situation(h)).projects[0]?.next[0]).toMatchObject({ kind: "start_task", targetId: "ready" });
  });

  it("releases tickets left in QA by a flow that ended, after a quiet hour, and nothing that still runs", async () => {
    const h = await project();
    const old = Math.floor(Date.now() / 1000) - ORPHAN_QUIET_SECONDS - 60;
    await h.db.exec(`
      INSERT INTO tasks (id, tenant_id, project_id, title, status, kind, updated_at) VALUES
        ('left', 'owner', 'shop', 'Abgebrochen', 'qa', 'task', ${old}),
        ('fresh', 'owner', 'shop', 'Gerade eben', 'qa', 'task', unixepoch()),
        ('flow', 'owner', 'shop', 'QA im Ablauf', 'qa', 'task', ${old}),
        ('review', 'owner', 'shop', 'QA über Übergabe', 'qa', 'task', ${old}),
        ('other', 'other', NULL, 'Anderer Mandant', 'qa', 'task', ${old});
      INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES
        ('gone', 'owner', 'left', 'shop', 'delivery', 'cancelled', 'qa', 'test'),
        ('open', 'owner', 'flow', 'shop', 'delivery', 'running', 'qa', 'test');
      INSERT INTO threads (id, tenant_id, agent_id, title) VALUES ('th', 'owner', 'reviewer', 'QA');
      INSERT INTO task_reviews (id, task_id, reviewer_agent_id, thread_id, status) VALUES ('r1', 'review', 'reviewer', 'th', 'running');
    `);
    expect((await situation(h)).projects[0]?.tasks.qa).toBe(4);

    expect(await releaseOrphanTickets(h.env)).toBe(2);
    expect(await statusOf(h, "left")).toBe("backlog");
    expect(await statusOf(h, "other")).toBe("backlog");
    for (const id of ["fresh", "flow", "review"]) expect(await statusOf(h, id)).toBe("qa");
    expect(await releaseOrphanTickets(h.env)).toBe(0);
  });

  it("says why a flow waits for Ugur, and the autopilot names it while the ticket is still his", async () => {
    const h = await project();
    const why = "Die Umsetzung ist nach 4 Runden nicht prüfbar fertig: code_verify hat nichts ausführen können (kein Prüfskript).";
    await h.db.exec(`
      INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('stuck', 'owner', 'shop', 'Prüfskript', 'blocked', 'task');
      INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by, note) VALUES ('wr', 'owner', 'stuck', 'shop', 'delivery', 'waiting_owner', 'implement', 'test', '${why}');
    `);
    const steps = (await situation(h)).projects[0]!.next;
    const accept = steps.find((step) => step.kind === "accept")!;
    expect(accept).toMatchObject({ targetId: "stuck", detail: why, stuck: why });

    const decision = decide(steps.filter((step) => step.kind === "accept"), { now: 0, questionAge: {}, graceSeconds: 1_800, withinHours: true, hasGoal: true, initiativesToday: 0, initiativesPerDay: 2, stuck: { stuck: 600 }, ownerGraceSeconds: OWNER_GRACE_SECONDS });
    expect(decision.moves).toEqual([]);
    expect(decision.waiting).toContain("kein Prüfskript");
  });

  it("lets the autopilot go on every five minutes and keeps the full maintenance to the quarter hour", async () => {
    const h = await project();
    const old = Math.floor(Date.now() / 1000) - ORPHAN_QUIET_SECONDS - 60;
    await h.db.exec(`INSERT INTO tasks (id, tenant_id, project_id, title, status, kind, updated_at) VALUES ('left', 'owner', 'shop', 'Abgebrochen', 'qa', 'task', ${old})`);
    const between = await clockWork(h.env, Date.UTC(2026, 11, 6, 9, 5));
    expect(between).toEqual({ orphansReleased: 1, autopilotMoves: 0 });
    const quarter = await clockWork(h.env, Date.UTC(2026, 11, 6, 9, 15));
    expect(quarter).toMatchObject({ orphansReleased: 0, autopilotMoves: 0, staleSteps: 0 });
  });
});
