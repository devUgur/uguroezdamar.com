import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runAutopilot } from "../apps/api/src/work/autopilot.ts";
import { type AutopilotFacts, decide, OWNER_GRACE_SECONDS } from "../apps/api/src/work/autopilot-plan.ts";
import type { NextStep } from "../apps/api/src/work/situation.ts";
import { continueSprint } from "../apps/api/src/workflow/engine.ts";
import { holdWakes } from "../apps/api/src/work/wake.ts";
import { ROUNDS_SPENT } from "../apps/api/src/workflow/delivery.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Platform masterplan, R1 (06.12.2026): no gate without a way on. On dev a project stood still for a day because one
 * ticket waited for Ugur and that stopped its whole sprint, and nothing ever took the waiting ticket further. Now such a
 * ticket holds only the tickets that depend on it; with the autopilot on, after a grace period it gets one last round
 * with the reason, and when it comes back to Ugur again it goes back to the backlog, its dependents with it, so the
 * sprint can finish. The planner plans them again at once (U10, tests/scenario-wake.test.ts).
 */
const OWNER = { "x-portal-scopes": "organization:write,github:write" };

// The ticks here are dated by hand; the wake-up call after an event (work/wake.ts) would take them at today's time.
beforeEach(() => holdWakes(true));
afterEach(() => holdWakes(false));

const facts = (over: Partial<AutopilotFacts> = {}): AutopilotFacts => ({
  now: 0, questionAge: {}, graceSeconds: 1_800, withinHours: true, hasGoal: true, initiativesToday: 0, initiativesPerDay: 2, stuck: {}, ownerGraceSeconds: OWNER_GRACE_SECONDS, ...over,
});
const step = (kind: NextStep["kind"], extra: Partial<NextStep> = {}): NextStep => ({ kind, label: kind, projectId: "p", ...extra });

describe("the autopilot's decision on a ticket that waits for Ugur", () => {
  it("leaves it to Ugur for the grace period, settles it after, and never takes a ticket that awaits acceptance", () => {
    const steps = [step("accept", { targetId: "t1", on: "ticket" }), step("unblock", { targetId: "t1", on: "ticket" }), step("accept", { targetId: "t2", on: "ticket" })];
    const early = decide(steps, facts({ stuck: { t1: 600 } }));
    expect(early.moves).toEqual([]);
    expect(early.waiting).toMatch(/noch 110 Min\. auf deine Entscheidung/);
    // Once, although the ticket is both waiting and blocked; t2 awaits acceptance, which is a merge.
    expect(decide(steps, facts({ stuck: { t1: OWNER_GRACE_SECONDS } })).moves).toEqual([{ kind: "settle", taskId: "t1" }]);
    expect(decide([step("accept", { targetId: "t2", on: "ticket" })], facts()).waiting).toMatch(/Wartet auf deinen Merge/);
    expect(decide([step("unblock", { targetId: "t3", on: "ticket" })], facts({ stuck: { t3: 9_000 } })).moves).toEqual([{ kind: "settle", taskId: "t3" }]);
  });
});

function setup() {
  const chats: string[] = [];
  const agents = { get: () => ({ chat: async (input: { text: string }) => { chats.push(input.text); return { accepted: true }; }, stop: async () => undefined }) };
  return { ...apiHarness({ AGENTS: agents }), chats };
}
type Harness = ReturnType<typeof setup>;

async function sprintTicket(h: Harness, title: string): Promise<string> {
  const created = (await h.request("/api/tasks", { method: "POST", body: { title, projectId: "uguroezdamar" } })).body as { id: string };
  await h.db.prepare("UPDATE tasks SET sprint_id = 's1', status = 'ready' WHERE id = ?").bind(created.id).run();
  return created.id;
}
const ticket = (h: Harness, id: string) => h.db.prepare("SELECT status, sprint_id, output FROM tasks WHERE id = ?").bind(id).first<{ status: string; sprint_id: string | null; output: string | null }>();
const runOf = (h: Harness, id: string) => h.db.prepare("SELECT status, step FROM workflow_runs WHERE task_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(id).first<{ status: string; step: string }>();
/** What the engine does when a flow hands a ticket to Ugur (waitForOwner with a block), dated back by `hours`. */
const handToUgur = (h: Harness, id: string, note: string, hours: number) =>
  h.db.exec(`UPDATE workflow_runs SET status = 'waiting_owner', note = '${note}', updated_at = unixepoch() - ${hours * 3_600} WHERE task_id = '${id}' AND status IN ('running', 'waiting_owner');
    UPDATE workflow_steps SET status = 'done', finished_at = unixepoch() WHERE status = 'running' AND run_id IN (SELECT id FROM workflow_runs WHERE task_id = '${id}');
    UPDATE tasks SET status = 'blocked' WHERE id = '${id}'`);

describe("a ticket that waits for Ugur in a sprint", () => {
  it("holds only its dependents; the autopilot gives it a last round, then lays it aside with them, and the sprint goes on", async () => {
    const h = setup();
    await h.db.exec("INSERT INTO sprints (id, tenant_id, project_id, name, status, starts_at) VALUES ('s1', 'owner', 'uguroezdamar', 'Sprint 1', 'active', unixepoch())");
    const measure = await sprintTicket(h, "Hänger messen");
    const other = await sprintTicket(h, "README ergänzen");
    const fix = await sprintTicket(h, "Hänger beheben");
    await h.db.prepare("INSERT INTO task_dependencies (tenant_id, task_id, depends_on) VALUES ('owner', ?, ?)").bind(fix, measure).run();

    // The first ticket runs and ends with Ugur: before R1 nothing else of the sprint started.
    expect(await continueSprint(h.env, "owner", "s1")).toBe(measure);
    await handToUgur(h, measure, "QA hat die Arbeit 3-mal zurückgegeben: Messwerte vom Gerät fehlen.", 1);
    expect(await continueSprint(h.env, "owner", "s1")).toBe(other);
    expect(await ticket(h, fix)).toMatchObject({ status: "ready" });
    await handToUgur(h, other, "läuft", 0);
    await h.db.exec(`UPDATE workflow_runs SET status = 'running' WHERE task_id = '${other}'; UPDATE tasks SET status = 'in_progress' WHERE id = '${other}'`);

    // Within the grace period the ticket is Ugur's.
    await h.db.exec("UPDATE projects SET goal_at = unixepoch() WHERE id = 'uguroezdamar'");
    expect((await h.request("/api/projects/uguroezdamar/autopilot", { method: "PUT", body: { enabled: true }, headers: OWNER })).status).toBe(200);
    expect((await runAutopilot(h.env))[0]).toMatchObject({ outcome: "waiting", detail: expect.stringMatching(/noch 60 Min\. auf deine Entscheidung/) });

    // After it: one last round, told why and what to do with the part only Ugur can do.
    await h.db.exec(`UPDATE workflow_runs SET updated_at = unixepoch() - 3 * 3600 WHERE task_id = '${measure}'`);
    const last = await runAutopilot(h.env);
    expect(last[0]).toMatchObject({ move: "last_round", outcome: "done", detail: expect.stringContaining("Hänger messen") });
    expect(await runOf(h, measure)).toEqual({ status: "running", step: "implement" });
    expect(await ticket(h, measure)).toMatchObject({ status: "in_progress" });
    expect(h.chats.at(-1)).toContain("letzte Runde");
    expect(h.chats.at(-1)).toContain("Messwerte vom Gerät fehlen");

    // It comes back to Ugur: now it goes back to the backlog, with the ticket that depends on it, both out of the sprint.
    await handToUgur(h, measure, "QA braucht deine Einschätzung: Messung fehlt weiter.", 3);
    const aside = await runAutopilot(h.env);
    expect(aside[0]).toMatchObject({ move: "lay_aside", outcome: "done", detail: expect.stringContaining("mit 1 abhängigen") });
    expect(await runOf(h, measure)).toMatchObject({ status: "cancelled" });
    expect(await ticket(h, measure)).toMatchObject({ status: "backlog", sprint_id: null, output: expect.stringContaining("Messung fehlt weiter") });
    expect(await ticket(h, fix)).toMatchObject({ status: "backlog", sprint_id: null, output: expect.stringContaining("Hänger messen") });
    const log = await h.db.prepare("SELECT reason FROM task_transitions WHERE task_id = ? AND to_status = 'backlog'").bind(measure).first<{ reason: string }>();
    expect(log?.reason).toBe("wartete zu lange auf Ugur");

    // Nothing left in the sprint waits for Ugur: once the other ticket is done, the sprint finishes.
    await h.db.exec(`UPDATE workflow_runs SET status = 'done' WHERE task_id = '${other}'; UPDATE tasks SET status = 'done' WHERE id = '${other}'`);
    await continueSprint(h.env, "owner", "s1");
    expect(await h.db.prepare("SELECT status FROM sprints WHERE id = 's1'").first()).toEqual({ status: "done" });
  });

  it("hands a ticket whose rounds are spent to the planner at once: no grace period, no last round (PL2)", async () => {
    const h = setup();
    await h.db.exec("INSERT INTO sprints (id, tenant_id, project_id, name, status, starts_at) VALUES ('s1', 'owner', 'uguroezdamar', 'Sprint 1', 'active', unixepoch())");
    const spent = await sprintTicket(h, "Prüfskript anlegen");
    expect(await continueSprint(h.env, "owner", "s1")).toBe(spent);
    await handToUgur(h, spent, `${ROUNDS_SPENT} Die Umsetzung ist nach 3 Runden nicht prüfbar fertig: code_verify ist rot.`, 0);
    await h.db.exec("UPDATE projects SET goal_at = unixepoch() WHERE id = 'uguroezdamar'");
    await h.request("/api/projects/uguroezdamar/autopilot", { method: "PUT", body: { enabled: true }, headers: OWNER });
    expect((await runAutopilot(h.env))[0]).toMatchObject({ move: "lay_aside", outcome: "done", detail: expect.stringContaining("Prüfskript anlegen") });
    expect(await ticket(h, spent)).toMatchObject({ status: "backlog", sprint_id: null, output: expect.stringContaining("Runden verbraucht") });
    const log = await h.db.prepare("SELECT reason FROM task_transitions WHERE task_id = ? AND to_status = 'backlog'").bind(spent).first<{ reason: string }>();
    expect(log?.reason).toBe("Rundenbudget verbraucht");
  });

  it("lays a blocked ticket without a flow aside after the grace period", async () => {
    const h = setup();
    await h.db.exec("INSERT INTO sprints (id, tenant_id, project_id, name, status, starts_at) VALUES ('s1', 'owner', 'uguroezdamar', 'Sprint 1', 'active', unixepoch())");
    const stuck = await sprintTicket(h, "Zugang anlegen");
    await h.db.exec(`UPDATE tasks SET status = 'blocked', output = 'Braucht einen Zugang von Ugur.', updated_at = unixepoch() - 3 * 3600 WHERE id = '${stuck}'`);
    await h.db.exec("UPDATE projects SET goal_at = unixepoch() WHERE id = 'uguroezdamar'");
    await h.request("/api/projects/uguroezdamar/autopilot", { method: "PUT", body: { enabled: true }, headers: OWNER });
    expect((await runAutopilot(h.env))[0]).toMatchObject({ move: "lay_aside", detail: expect.stringContaining("Braucht einen Zugang") });
    expect(await ticket(h, stuck)).toMatchObject({ status: "backlog", sprint_id: null });
    // It was the sprint's only ticket: the sprint is over, not active for ever with nothing in it (U10).
    expect(await h.db.prepare("SELECT status FROM sprints WHERE id = 's1'").first()).toEqual({ status: "done" });
  });
});
