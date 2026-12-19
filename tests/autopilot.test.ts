import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { AGENTS } from "../apps/api/src/agents/registry.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { type AutopilotMoves, runAutopilot } from "../apps/api/src/work/autopilot.ts";
import { type AutopilotFacts, autopilotAnswer, decide, DEFAULT_ANSWER, FAILURES_PER_DAY, NEXT_INITIATIVE_TITLE } from "../apps/api/src/work/autopilot-plan.ts";
import type { NextStep } from "../apps/api/src/work/situation.ts";
import { holdWakes } from "../apps/api/src/work/wake.ts";
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { apiHarness, aroundTheClock } from "./_helpers/api-env.ts";

/**
 * ADR 0067 (04.12.2026): Ugur only states his wish. Nothing ran by itself because every gate waited for his click and
 * nobody acted on the next step the situation computed. The autopilot takes that step: it answers questions with their
 * proposal after a grace period, approves goal, design, plan and review patch, starts sprints and tickets, and plans
 * the next initiative from PRODUCT.md. Merges, releases, CI and new repositories stay where ADR 0040 put them.
 */
const OWNER = { "x-portal-scopes": "organization:write,github:write" };
const MINUTE = 60_000;

// These tests are about the tick itself, with their own clock and moves: the wake-up call after an event (work/wake.ts,
// tests/scenario-wake.test.ts) would take the steps before the tick they check.
beforeEach(() => holdWakes(true));
afterEach(() => holdWakes(false));

const facts = (over: Partial<AutopilotFacts> = {}): AutopilotFacts => ({
  now: 0, questionAge: {}, graceSeconds: 1_800, withinHours: true, hasGoal: true, initiativesToday: 0, initiativesPerDay: 2, stuck: {}, ownerGraceSeconds: 7_200, ...over,
});
const step = (kind: NextStep["kind"], extra: Partial<NextStep> = {}): NextStep => ({ kind, label: kind, projectId: "p", ...extra });

describe("the autopilot's decision", () => {
  it("answers questions only after the grace period and never accepts a ticket", () => {
    const steps = [step("answer_questions", { targetId: "ini", on: "initiative" }), step("accept", { targetId: "t1", on: "ticket" }), step("start_sprint", { targetId: "s1", on: "sprint" })];
    const early = decide(steps, facts({ questionAge: { ini: 600 } }));
    expect(early.moves).toEqual([{ kind: "start_sprint", sprintId: "s1" }]);
    expect(early.waiting).toMatch(/noch 20 Min\./);
    expect(decide(steps, facts({ questionAge: { ini: 1_800 } })).moves[0]).toEqual({ kind: "answer", initiativeId: "ini" });
  });

  it("plans the next initiative only with a goal, inside the operating window and under the daily cap", () => {
    expect(decide([step("goal"), step("plan")], facts({ hasGoal: false })).moves).toEqual([{ kind: "start_goal" }]);
    expect(decide([step("plan")], facts()).moves).toEqual([{ kind: "next_initiative" }]);
    expect(decide([step("plan")], facts({ initiativesToday: 2 }))).toMatchObject({ moves: [], waiting: expect.stringMatching(/morgen/) });
    expect(decide([step("goal"), step("plan")], facts({ withinHours: false }))).toMatchObject({ moves: [], waiting: expect.stringMatching(/Betriebsfenster/) });
  });

  it("answers with the proposal, else the first option, else a rule to decide alone", () => {
    expect(autopilotAnswer({ proposal: " Stripe ", options: [] })).toBe("Stripe");
    expect(autopilotAnswer({ proposal: null, options: ["Ja", "Nein"] })).toBe("Ja");
    expect(autopilotAnswer({ proposal: null, options: [] })).toBe(DEFAULT_ANSWER);
  });
});

function setup() {
  const chats: { agentId: string; text: string }[] = [];
  const agents = { get: () => ({ chat: async (input: { agentId: string; text: string }) => void chats.push(input) ?? { accepted: true }, stop: async () => undefined }) };
  return { ...apiHarness({ AGENTS: agents }), chats };
}
type Harness = ReturnType<typeof setup>;
const open = (db: Harness["db"]) =>
  db.prepare("SELECT step, agent_id, thread_id, attempt FROM workflow_steps WHERE status IN ('running', 'waiting_approval') ORDER BY started_at DESC, rowid DESC").first<{ step: string; agent_id: string; thread_id: string; attempt: number }>();
const finish = (env: Env, threadId: string, output: string) => stepFinished(env, { tenantId: "owner", threadId, outcome: "done", output });
const context = (env: Env, agentId: string, taskId: string): ToolContext => ({
  env, tenantId: "owner", agentId, threadId: "t", projectId: "uguroezdamar", repo: "devUgur/uguroezdamar.com", taskId, budget: new SubrequestBudget(),
});

describe("the autopilot on the real engine", () => {
  it("takes a wish to a running sprint without a click: answers the question after the grace period, approves the plan", async () => {
    const { request, env, db } = setup();
    await aroundTheClock({ db });
    await db.exec("UPDATE projects SET goal_at = unixepoch() WHERE id = 'uguroezdamar'");

    // Switching it on lifts a project below "high" to "high": otherwise every commit would still wait.
    expect((await request("/api/projects/uguroezdamar/autopilot", { method: "PUT", body: { enabled: true } })).status).toBe(403);
    const on = await request("/api/projects/uguroezdamar/autopilot", { method: "PUT", body: { enabled: true, graceMinutes: 30 }, headers: OWNER });
    expect(on.body).toMatchObject({ autopilot: { enabled: true, graceMinutes: 30 }, autonomy: "high" });
    const situation = (await request("/api/situation?project=uguroezdamar")).body as { projects: { autopilot: string }[] };
    expect(situation.projects[0]?.autopilot).toBe("on");

    // Ugur's wish; the intake asks him one question.
    const created = await request("/api/initiatives", { method: "POST", body: { projectId: "uguroezdamar", title: "Kundenportal", brief: "Kunden sollen sich anmelden und ihre Rechnungen sehen können." } });
    const initiativeId = (created.body as { initiativeId: string }).initiativeId;
    await toolByName("ask_owner")!.run({ questions: [{ question: "Rechnungen als PDF?", why: "Umfang", proposal: "Ja, als PDF zum Download" }] }, context(env, "chef", initiativeId));
    await finish(env, (await open(db))!.thread_id, "Ziel: Kundenportal.\nÜbergabe:\n- Frage offen");

    // Within the grace period the question is Ugur's.
    const early = await runAutopilot(env, { now: Date.now() + 5 * MINUTE });
    expect(early).toEqual([expect.objectContaining({ projectId: "uguroezdamar", outcome: "waiting", detail: expect.stringMatching(/Rückfragen warten noch/) })]);
    // After it, the proposal is the answer and the intake runs again with it.
    const answered = await runAutopilot(env, { now: Date.now() + 31 * MINUTE });
    expect(answered[0]).toMatchObject({ move: "answer", outcome: "done" });
    expect(await db.one("SELECT answer FROM owner_questions")).toEqual({ answer: "Ja, als PDF zum Download" });
    expect(await open(db)).toMatchObject({ step: "intake", attempt: 2 });

    // The planner plans; the plan waits for approval, and the autopilot gives it.
    await finish(env, (await open(db))!.thread_id, "Ziel, Umfang, Annahmen.\nÜbergabe:\n- klar");
    const planner = context(env, "product-owner", initiativeId);
    const epic = (await toolByName("task_create")!.run({ kind: "epic", title: "Anmeldung", acceptanceCriteria: "Kunden können sich anmelden" }, planner)) as { id: string };
    const login = (await toolByName("task_create")!.run({ kind: "story", parentId: epic.id, title: "Login-Seite", acceptanceCriteria: "Login mit E-Mail", role: "developer" }, planner)) as { id: string };
    await toolByName("sprint_propose")!.run({ name: "Sprint 1", goal: "Kunden können sich anmelden", taskIds: [login.id] }, planner);
    await finish(env, (await open(db))!.thread_id, "Plan.\nÜbergabe:\n- bitte freigeben");
    expect(await db.one("SELECT status FROM workflow_runs WHERE task_id = '" + initiativeId + "'")).toEqual({ status: "awaiting_acceptance" });

    const approved = await runAutopilot(env, { now: Date.now() + 45 * MINUTE });
    expect(approved[0]).toMatchObject({ move: "approve_plan", outcome: "done" });
    expect(await db.one("SELECT status FROM sprints")).toEqual({ status: "active" });
    expect(await open(db)).toMatchObject({ step: "implement", agent_id: "developer" });

    // Everything it did is in the ledger and in the view.
    const view = (await request("/api/autopilot")).body as { projects: { projectId: string; log: { move: string }[]; lastNote: string }[] };
    const mine = view.projects.find((project) => project.projectId === "uguroezdamar")!;
    expect(mine.log.map((entry) => entry.move)).toEqual(["approve_plan", "answer"]);
    expect(mine.lastNote).toMatch(/Plan freigegeben/);
  });

  it("does nothing where it is off, and pauses a project after repeated failures until Ugur switches it on again", async () => {
    const { request, env, db } = setup();
    await aroundTheClock({ db });
    await db.exec("UPDATE projects SET goal_at = unixepoch() WHERE id = 'uguroezdamar'");
    const calls: string[] = [];
    const failing: AutopilotMoves = { run: async (_env, _caller, _project, move) => { calls.push(move.kind); throw new Error("GitHub antwortet nicht"); } };
    expect(await runAutopilot(env, { moves: failing })).toEqual([]);

    await request("/api/projects/uguroezdamar/autopilot", { method: "PUT", body: { enabled: true }, headers: OWNER });
    for (let tick = 0; tick < FAILURES_PER_DAY; tick += 1) expect((await runAutopilot(env, { moves: failing }))[0]).toMatchObject({ outcome: "failed", move: "next_initiative" });
    const paused = await runAutopilot(env, { moves: failing });
    expect(paused[0]).toMatchObject({ outcome: "paused", detail: expect.stringMatching(/3 Fehlschläge/) });
    expect(await runAutopilot(env, { moves: failing })).toEqual([expect.objectContaining({ outcome: "paused" })]);
    expect(calls).toHaveLength(FAILURES_PER_DAY);
    expect(((await request("/api/situation?project=uguroezdamar")).body as { projects: { autopilot: string }[] }).projects[0]?.autopilot).toBe("paused");

    // Switching on again clears the pause; the ledger still holds the failures, so the breaker stays the judge.
    await db.exec("DELETE FROM autopilot_log");
    await request("/api/projects/uguroezdamar/autopilot", { method: "PUT", body: { enabled: true }, headers: OWNER });
    const done: AutopilotMoves = { run: async () => ({ done: true, detail: "ok" }) };
    expect((await runAutopilot(env, { moves: done }))[0]).toMatchObject({ outcome: "done", move: "next_initiative" });
  });

  it("holds one tick per project at a time and starts nothing new outside the operating window", async () => {
    const { request, env, db } = setup();
    await db.exec("UPDATE projects SET goal_at = unixepoch() WHERE id = 'uguroezdamar'");
    await request("/api/projects/uguroezdamar/autopilot", { method: "PUT", body: { enabled: true }, headers: OWNER });
    const done: AutopilotMoves = { run: async () => ({ done: true, detail: "ok" }) };
    await db.exec("UPDATE project_autopilot SET lease_until = unixepoch() + 100");
    expect((await runAutopilot(env, { moves: done }))[0]).toMatchObject({ outcome: "busy" });
    await db.exec("UPDATE project_autopilot SET lease_until = NULL");
    // 3 o'clock in Berlin is outside the default window (6 to 24 o'clock).
    const night = Date.parse("2026-12-04T02:00:00Z");
    expect((await runAutopilot(env, { moves: done, now: night }))[0]).toMatchObject({ outcome: "waiting", detail: expect.stringMatching(/Betriebsfenster/) });
  });

  it("stops planning when its last initiative planned nothing", async () => {
    const { request, env, db } = setup();
    await aroundTheClock({ db });
    await db.exec(`UPDATE projects SET goal_at = unixepoch() WHERE id = 'uguroezdamar';
      INSERT INTO tasks (id, tenant_id, project_id, title, status, kind, created_by) VALUES ('ini', 'owner', 'uguroezdamar', '${NEXT_INITIATIVE_TITLE}', 'done', 'initiative', 'autopilot');
      INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES ('wr', 'owner', 'ini', 'uguroezdamar', 'planning', 'done', 'plan', 'autopilot')`);
    await request("/api/projects/uguroezdamar/autopilot", { method: "PUT", body: { enabled: true }, headers: OWNER });
    const result = await runAutopilot(env);
    expect(result[0]).toMatchObject({ outcome: "waiting", detail: expect.stringMatching(/letzte Plan des Autopiloten war leer/) });
    expect(Object.keys(AGENTS)).toContain("product-owner");
  });
});
