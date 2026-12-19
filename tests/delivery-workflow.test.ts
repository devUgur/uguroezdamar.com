import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { busyMessage, NO_CAPABLE_MODEL } from "../apps/api/src/models/port.ts";
import { criteriaFromOrder, FROM_ORDER, resumeWaitingSteps, stepFinished } from "../apps/api/src/workflow/engine.ts";
import { cutOffReason, cutOffSummary } from "../tooling/cli/src/commands/node-implement.ts";
import { MAX_BUSY_WAITS } from "../apps/api/src/workflow/recovery.ts";
import { ROUNDS_SPENT } from "../apps/api/src/workflow/delivery.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Phase P3 of ADR 0040: a task goes through the team. Agent runs are stubbed; the engine, the SQL and the routes are
 * real. A run "ends" here by calling stepFinished, as the runtime does when the agent's run is over.
 */
function setup() {
  const chats: { name: string; agentId: string; text: string }[] = [];
  const agents = {
    get: (name: string) => ({
      chat: async (input: { agentId: string; text: string }) => {
        chats.push({ name, agentId: input.agentId, text: input.text });
        return { accepted: true };
      },
      stop: async () => undefined,
    }),
  };
  const harness = apiHarness({ AGENTS: agents });
  const owner = { "x-portal-scopes": "organization:write" };
  return { ...harness, chats, owner };
}

async function readyTask(request: ReturnType<typeof setup>["request"]) {
  const created = (await request("/api/tasks", { method: "POST", body: { title: "Footer verlinken", description: "Impressum fehlt", projectId: "uguroezdamar" } })).body as { id: string };
  await request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
  return created.id;
}

async function openStep(db: ReturnType<typeof setup>["db"]) {
  return db.prepare("SELECT step, agent_id, thread_id, attempt FROM workflow_steps WHERE status IN ('running', 'waiting_approval') ORDER BY started_at DESC, rowid DESC").first<{ step: string; agent_id: string; thread_id: string; attempt: number }>();
}

/** code_verify ran in the step's conversation, as verify.ts records it. */
async function verified(db: ReturnType<typeof setup>["db"], threadId: string, state = "passed") {
  await db.prepare("INSERT INTO events (tenant_id, agent_id, thread_id, type, data) VALUES ('owner', 'developer', ?, 'code_verified', ?)")
    .bind(threadId, JSON.stringify({ way: "node", state, ref: "agent/x", commit: "a".repeat(40) })).run();
}

/** The run of a step ends, as the runtime reports it. */
const finish = (threadId: string, output = "Erledigt.\nÜbergabe:\n- Punkt") => (env: Env) =>
  stepFinished(env, { tenantId: "owner", threadId, outcome: "done", output });

describe("delivery workflow", () => {
  it("gives a ticket without an assigned agent to the team, not to the Assistent (orchestration plan O2)", async () => {
    const { request, db } = setup();
    const taskId = await readyTask(request);
    const started = await request(`/api/tasks/${taskId}/run`, { method: "POST" });
    expect(started.status).toBe(202);
    expect(started.body).toMatchObject({ taskId, workflowRunId: expect.any(String) });
    expect(await openStep(db)).toMatchObject({ step: "implement", agent_id: "developer" });
  });

  it("runs a task through the team, waits for approvals, reworks after QA and ends with Ugur's acceptance", async () => {
    const { request, env, db, chats } = setup();
    const taskId = await readyTask(request);

    const started = await request(`/api/tasks/${taskId}/delivery`, { method: "POST" });
    expect(started.status).toBe(202);
    // The slimmed flow (durchstich-plan.md): the developer starts at once, with the ticket and its criteria.
    expect(await openStep(db)).toMatchObject({ step: "implement", agent_id: "developer" });
    expect((await db.prepare("SELECT status FROM tasks WHERE id = ?").bind(taskId).first())?.status).toBe("in_progress");
    expect((await request(`/api/tasks/${taskId}/delivery`, { method: "POST" })).status).toBe(409);
    expect(chats.at(-1)?.text).toContain("Footer verlinken");
    expect(chats.at(-1)?.text).toContain("Abnahmekriterium");
    expect((await db.prepare("SELECT agent_id FROM tasks WHERE id = ?").bind(taskId).first())?.agent_id).toBe("developer");

    // the developer proposed a pull request: the step waits for Ugur's decision
    const implement = await openStep(db);
    await db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES ('ap-1', 'owner', 'developer', ?, 'repo_open_pull_request', '{}', 'pending')").bind(implement!.thread_id).run();
    await finish(implement!.thread_id)(env);
    expect(await openStep(db)).toMatchObject({ step: "implement" });
    expect((await db.prepare("SELECT status FROM workflow_steps WHERE thread_id = ?").bind(implement!.thread_id).first())?.status).toBe("waiting_approval");
    await db.prepare("UPDATE approvals SET status = 'approved', details = ? WHERE id = 'ap-1'").bind(JSON.stringify({ args: { branch: "agent/footer-link" } })).run();
    await verified(db, implement!.thread_id);
    await finish(implement!.thread_id, "PR #12 offen.\nÜbergabe:\n- PR #12")(env);

    // QA starts through the existing independent review and asks for rework once
    const qa = await openStep(db);
    expect(qa).toMatchObject({ step: "qa", agent_id: "reviewer" });
    // Each step is its own conversation: the one before points to where the work goes on.
    const handoff = await db.prepare("SELECT agent_id, data FROM events WHERE type = 'workflow_handoff' AND thread_id = ?").bind(implement!.thread_id).first<{ agent_id: string; data: string }>();
    expect(handoff?.agent_id).toBe("developer");
    expect(JSON.parse(handoff?.data ?? "{}")).toMatchObject({ nextThreadId: qa!.thread_id, step: "qa", agentId: "reviewer" });
    expect((await db.prepare("SELECT status FROM tasks WHERE id = ?").bind(taskId).first())?.status).toBe("qa");
    await db.prepare("UPDATE task_reviews SET status = 'completed', verdict = 'changes_requested', summary = 'Link fehlt im Footer' WHERE thread_id = ?").bind(qa!.thread_id).run();
    await db.prepare("UPDATE tasks SET status = 'in_progress' WHERE id = ?").bind(taskId).run();
    await finish(qa!.thread_id)(env);
    const rework = await openStep(db);
    expect(rework).toMatchObject({ step: "implement", attempt: 2 });
    const back = await db.prepare("SELECT data FROM events WHERE type = 'workflow_handoff' AND thread_id = ?").bind(qa!.thread_id).first<{ data: string }>();
    expect(JSON.parse(back?.data ?? "{}")).toMatchObject({ nextThreadId: rework!.thread_id, attempt: 2 });
    expect(chats.at(-1)?.text).toContain("QA hat Nacharbeit verlangt");
    expect(chats.at(-1)?.text).toContain("Link fehlt im Footer");
    // The rework continues the open pull request.
    expect(chats.at(-1)?.text).toContain("agent/footer-link");

    // second round passes; the run waits for Ugur's acceptance, without a report step of its own
    await verified(db, rework!.thread_id);
    await finish(rework!.thread_id)(env);
    const qa2 = await openStep(db);
    await db.prepare("UPDATE task_reviews SET status = 'completed', verdict = 'pass', summary = 'ok' WHERE thread_id = ?").bind(qa2!.thread_id).run();
    await finish(qa2!.thread_id)(env);
    expect(await openStep(db)).toBeNull();
    const deliveries = (await request("/api/deliveries")).body as { taskId: string; status: string; rework: number; steps: { step: string }[] }[];
    expect(deliveries[0]).toMatchObject({ taskId, status: "awaiting_acceptance", rework: 1 });
    expect(deliveries[0]?.steps.map((step) => step.step)).toEqual(["implement", "qa", "implement", "qa"]);
    // Every finished step is rated from what the platform recorded (ADR 0056, E1).
    const scores = (deliveries[0] as unknown as { steps: { scores: { scorer: string; score: number; reason: string | null }[] }[] }).steps.map((step) =>
      Object.fromEntries(step.scores.map((entry) => [entry.scorer, entry.score])));
    expect(scores).toEqual([
      { delivery_evidence: 0, first_try: 1, handoff: 1 },
      { qa_decided: 0.5 },
      { delivery_evidence: 0, first_try: 0.5, handoff: 1 },
      { qa_decided: 0.5 },
    ]);
    const summary = (await request("/api/workflow-scores")).body as { scores: { agentId: string; scorer: string; mean: number; steps: number }[] };
    expect(summary.scores).toContainEqual({ agentId: "developer", scorer: "first_try", mean: 0.75, steps: 2 });

    const accepted = await request(`/api/tasks/${taskId}`, { method: "PATCH", body: { status: "done", completionNote: "Footer-Link geprüft und abgenommen." } });
    expect(accepted.status).toBe(200);
    expect((await db.prepare("SELECT status FROM workflow_runs WHERE task_id = ?").bind(taskId).first())?.status).toBe("done");
  });

  it("sends an implementation back until it has a pull request and a real, green run, then asks Ugur", async () => {
    const { request, env, db, chats } = setup();
    const taskId = await readyTask(request);
    await request(`/api/tasks/${taskId}/delivery`, { method: "POST" });

    // Round 1: GitHub refused the commit, no pull request.
    const first = await openStep(db);
    await db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES ('ap-3', 'owner', 'developer', ?, 'repo_commit_files', '{}', 'failed')").bind(first!.thread_id).run();
    await stepFinished(env, { tenantId: "owner", threadId: first!.thread_id, outcome: "done", output: "Commit fehlgeschlagen: GitHub 403.\nÜbergabe:\n- kein PR" });
    expect(await openStep(db)).toMatchObject({ step: "implement", attempt: 2 });
    expect(chats.at(-1)?.text).toContain("noch keinen Pull Request");

    // Round 2: a pull request, but the repository has no check script.
    const second = await openStep(db);
    await db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES ('ap-4', 'owner', 'developer', ?, 'repo_open_pull_request', ?, 'approved')")
      .bind(second!.thread_id, JSON.stringify({ args: { branch: "agent/md-config" } })).run();
    await verified(db, second!.thread_id, "no_check");
    await finish(second!.thread_id)(env);
    expect(await openStep(db)).toMatchObject({ step: "implement", attempt: 3 });
    expect(chats.at(-1)?.text).toContain("package.json");
    expect(chats.at(-1)?.text).toContain("agent/md-config");
    expect((await db.prepare("SELECT COUNT(*) AS n FROM workflow_steps WHERE step = 'qa'").first<{ n: number }>())?.n).toBe(0);

    // A round without a checkable result raises the ticket a tier for the next one (PL2).
    expect((await db.prepare("SELECT escalated FROM tasks WHERE id = ?").bind(taskId).first<{ escalated: number }>())?.escalated).toBe(1);

    // Round 3 stays red: the budget of three rounds is spent, the note says so, and retrying runs the implementation again.
    const third = await openStep(db);
    await verified(db, third!.thread_id, "failed");
    await finish(third!.thread_id)(env);
    const run = await db.prepare("SELECT status, step, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ status: string; step: string; note: string }>();
    expect(run).toMatchObject({ status: "waiting_owner", step: "implement" });
    expect(run?.note).toContain("nach 3 Runden");
    expect(run?.note.startsWith(ROUNDS_SPENT)).toBe(true);
    expect((await request(`/api/tasks/${taskId}/delivery/retry`, { method: "POST" })).status).toBe(200);
    expect(await openStep(db)).toMatchObject({ step: "implement", attempt: 4 });
    // The new round learns why the run waited.
    expect(chats.at(-1)?.text).toContain("Grund, warum der Ablauf wartete");
  });

  it("takes the order as the criteria of a ticket that has none, and keeps the ones it has (efficiency plan E8b)", async () => {
    const { request, db } = setup();
    const bare = await readyTask(request);
    expect((await request(`/api/tasks/${bare}/delivery`, { method: "POST" })).status).toBe(202);
    const taken = (await db.prepare("SELECT acceptance_criteria FROM tasks WHERE id = ?").bind(bare).first<{ acceptance_criteria: string }>())!.acceptance_criteria;
    expect(taken.startsWith(FROM_ORDER)).toBe(true);
    expect(taken).toContain("Footer verlinken: Impressum fehlt");
    expect(criteriaFromOrder({ title: " Titel ", description: null })).toBe(`${FROM_ORDER}\n- Umgesetzt ist, was der Auftrag verlangt: Titel\n- Außerhalb des Auftrags ist nichts geändert.`);

    const other = setup();
    const own = (await other.request("/api/tasks", { method: "POST", body: { title: "Kopfzeile", acceptanceCriteria: "Logo links", projectId: "uguroezdamar" } })).body as { id: string };
    await other.request(`/api/tasks/${own.id}`, { method: "PATCH", body: { status: "ready" } });
    expect((await other.request(`/api/tasks/${own.id}/delivery`, { method: "POST" })).status).toBe(202);
    expect((await other.db.prepare("SELECT acceptance_criteria FROM tasks WHERE id = ?").bind(own.id).first<{ acceptance_criteria: string }>())!.acceptance_criteria).toBe("Logo links");
  });

  it("sends a run the machine cut off back to the developer although its check is green (efficiency plan E6b)", async () => {
    const { request, env, db, chats } = setup();
    const taskId = await readyTask(request);
    await request(`/api/tasks/${taskId}/delivery`, { method: "POST" });
    const first = await openStep(db);
    await db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES ('ap-cut', 'owner', 'developer', ?, 'repo_open_pull_request', ?, 'approved')")
      .bind(first!.thread_id, JSON.stringify({ args: { branch: "agent/x" } })).run();
    await verified(db, first!.thread_id, "passed");
    await stepFinished(env, { tenantId: "owner", threadId: first!.thread_id, outcome: "done", output: cutOffSummary(cutOffReason("Claude Code", "time", 1_500), 3, "Schema angelegt, Routen fehlen noch.") });
    expect(await openStep(db)).toMatchObject({ step: "implement", attempt: 2 });
    expect(chats.at(-1)?.text).toContain("vor dem Ende beendet");
    expect((await db.prepare("SELECT COUNT(*) AS n FROM workflow_steps WHERE step = 'qa'").first<{ n: number }>())?.n).toBe(0);
  });

  it("waits for Ugur when the developer asks, and runs the step again with his answer (efficiency plan E9)", async () => {
    const { request, env, db, chats, owner } = setup();
    const taskId = await readyTask(request);
    await request(`/api/tasks/${taskId}/delivery`, { method: "POST" });
    const first = await openStep(db);
    await db.prepare("INSERT INTO owner_questions (id, tenant_id, initiative_id, question, kind, asked_by) VALUES ('q-1', 'owner', ?, ?, 'yes_no', 'developer')").bind(taskId, "Soll das Impressum auch in die App?").run();
    await stepFinished(env, { tenantId: "owner", threadId: first!.thread_id, outcome: "done", output: "Eine Frage ist offen.\nÜbergabe:\n- wartet" });

    // No second try, no QA: the ticket is Ugur's until he answers.
    expect(await openStep(db)).toBeNull();
    expect(await db.prepare("SELECT status, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first()).toMatchObject({ status: "waiting_owner", note: expect.stringContaining("1 Rückfrage(n) an dich") });
    expect((await db.prepare("SELECT status FROM tasks WHERE id = ?").bind(taskId).first<{ status: string }>())?.status).toBe("blocked");

    const answered = await request(`/api/initiatives/${taskId}/answers`, { method: "POST", headers: owner, body: { answers: [{ id: "q-1", answer: "Nein, nur die Website." }] } });
    expect(answered.status).toBeLessThan(300);
    expect(await openStep(db)).toMatchObject({ step: "implement", attempt: 2 });
    expect(chats.at(-1)?.text).toContain("Soll das Impressum auch in die App?");
    expect(chats.at(-1)?.text).toContain("→ Nein, nur die Website.");
    expect((await db.prepare("SELECT status FROM tasks WHERE id = ?").bind(taskId).first<{ status: string }>())?.status).toBe("in_progress");
  });

  it("repeats a failed step by itself twice, then hands it to Ugur, lets him retry it, and can be cancelled", async () => {
    const { request, env, db, chats } = setup();
    const taskId = await readyTask(request);
    await request(`/api/tasks/${taskId}/delivery`, { method: "POST" });
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const open = await openStep(db);
      expect(open).toMatchObject({ step: "implement", attempt });
      await stepFinished(env, { tenantId: "owner", threadId: open!.thread_id, outcome: "failed", output: "Ich habe nach 24 Schritten angehalten, damit nichts aus dem Ruder läuft." });
      // The engine runs it again itself and tells the new pass why.
      expect(await db.prepare("SELECT status FROM workflow_runs WHERE task_id = ?").bind(taskId).first()).toMatchObject({ status: "running" });
      expect(chats.at(-1)?.text).toContain("Schrittlimit erreicht");
    }
    const third = await openStep(db);
    expect(third).toMatchObject({ step: "implement", attempt: 3 });
    await stepFinished(env, { tenantId: "owner", threadId: third!.thread_id, outcome: "failed", output: "Modell nicht erreichbar" });
    const held = await db.prepare("SELECT status, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ status: string; note: string }>();
    expect(held).toMatchObject({ status: "waiting_owner" });
    expect(held?.note).toContain("2-mal selbst wiederholt");
    expect((await db.prepare("SELECT status FROM tasks WHERE id = ?").bind(taskId).first())?.status).toBe("blocked");

    expect((await request(`/api/tasks/${taskId}/delivery/retry`, { method: "POST" })).status).toBe(200);
    expect(await openStep(db)).toMatchObject({ step: "implement", attempt: 4 });
    expect((await db.prepare("SELECT status FROM tasks WHERE id = ?").bind(taskId).first())?.status).toBe("in_progress");

    const retried = await openStep(db);
    await db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES ('ap-2', 'owner', 'chef', ?, 'repo_commit_files', '{}', 'pending')").bind(retried!.thread_id).run();
    expect((await request(`/api/tasks/${taskId}/delivery/cancel`, { method: "POST" })).status).toBe(200);
    // the open proposal of the cancelled workflow is withdrawn with it
    expect((await db.prepare("SELECT status FROM approvals WHERE id = 'ap-2'").first())?.status).toBe("rejected");
    expect(await openStep(db)).toBeNull();
    expect((await db.prepare("SELECT status FROM workflow_runs WHERE task_id = ?").bind(taskId).first())?.status).toBe("cancelled");
    // a run that ends after the cancel changes nothing
    expect(await stepFinished(env, { tenantId: "owner", threadId: "unbekannt", outcome: "done", output: "" })).toBe(false);
  });

  it("parks a step whose models were all busy until the first is free, starts it then and asks Ugur only after many waits", async () => {
    const { request, env, db, chats } = setup();
    const taskId = await readyTask(request);
    await request(`/api/tasks/${taskId}/delivery`, { method: "POST" });
    const busy = `Das Modell hat nicht geantwortet: ${busyMessage("coder", 10 * 60_000, "nvidia/x: 429")}`;
    const first = await openStep(db);
    await stepFinished(env, { tenantId: "owner", threadId: first!.thread_id, outcome: "failed", output: busy });

    // Not run again at once, not handed to Ugur: the run waits and says until when.
    const run = await db.prepare("SELECT status, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ status: string; note: string }>();
    expect(run).toMatchObject({ status: "running" });
    expect(run?.note).toMatch(/ausgelastet; „.+“ geht um \d\d:\d\d Uhr weiter/);
    expect(await openStep(db)).toBeNull();
    const wait = await db.prepare("SELECT not_before, attempt FROM workflow_waits").first<{ not_before: number; attempt: number }>();
    expect(wait?.attempt).toBe(2);
    expect(wait!.not_before * 1000 - Date.now()).toBeGreaterThan(9 * 60_000);

    // The clock before the time: nothing starts. After it: the step runs again and knows why it was interrupted.
    expect(await resumeWaitingSteps(env as Env)).toBe(0);
    const resumeNow = () => db.prepare("UPDATE workflow_waits SET not_before = unixepoch() - 1").run();
    await resumeNow();
    expect(await resumeWaitingSteps(env as Env)).toBe(1);
    expect(await openStep(db)).toMatchObject({ step: "implement", attempt: 2 });
    expect(chats.at(-1)?.text).toContain("unterbrochen, weil kein Modell antworten konnte");
    expect((await db.prepare("SELECT status FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ status: string }>())?.status).toBe("running");

    // A wait is no failed round: an ordinary failure afterwards is still repeated by itself.
    const second = await openStep(db);
    await stepFinished(env, { tenantId: "owner", threadId: second!.thread_id, outcome: "failed", output: "Ich habe nach 24 Schritten angehalten, damit nichts aus dem Ruder läuft." });
    expect(await openStep(db)).toMatchObject({ step: "implement", attempt: 3 });

    // Busy again and again: after MAX_BUSY_WAITS waits in a row Ugur decides.
    for (let wait = 1; wait <= MAX_BUSY_WAITS; wait += 1) {
      const open = await openStep(db);
      await stepFinished(env, { tenantId: "owner", threadId: open!.thread_id, outcome: "failed", output: busy });
      await resumeNow();
      expect(await resumeWaitingSteps(env as Env)).toBe(1);
    }
    const last = await openStep(db);
    await stepFinished(env, { tenantId: "owner", threadId: last!.thread_id, outcome: "failed", output: busy });
    const held = await db.prepare("SELECT status, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ status: string; note: string }>();
    expect(held).toMatchObject({ status: "waiting_owner" });
    expect(held?.note).toContain(`${MAX_BUSY_WAITS + 1}-mal hintereinander ausgelastet`);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM workflow_waits").first<{ n: number }>())?.n).toBe(0);
  });

  it("hands a step no capable model can take to Ugur at once, without repeating it", async () => {
    const { request, env, db } = setup();
    const taskId = await readyTask(request);
    await request(`/api/tasks/${taskId}/delivery`, { method: "POST" });
    const first = await openStep(db);
    await stepFinished(env, { tenantId: "owner", threadId: first!.thread_id, outcome: "failed", output: `Das Modell hat nicht geantwortet: ${NO_CAPABLE_MODEL} für "coder": …` });
    const held = await db.prepare("SELECT status, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ status: string; note: string }>();
    expect(held).toMatchObject({ status: "waiting_owner" });
    expect(held?.note).toContain("Hinterlege einen Schlüssel");
    expect(await openStep(db)).toBeNull();
  });

  it("only takes tasks that are ready", async () => {
    const { request } = setup();
    const created = (await request("/api/tasks", { method: "POST", body: { title: "Noch im Backlog", projectId: "uguroezdamar" } })).body as { id: string };
    expect((await request(`/api/tasks/${created.id}/delivery`, { method: "POST" })).status).toBe(409);
  });
});

describe("the list of deliveries", () => {
  it("still names the steps of runs from before the flow was slimmed", async () => {
    const { request, db } = setup();
    const taskId = await readyTask(request);
    await request(`/api/tasks/${taskId}/delivery`, { method: "POST" });
    const run = await db.prepare("SELECT id FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ id: string }>();
    await db.prepare("INSERT INTO workflow_steps (id, tenant_id, run_id, step, agent_id, thread_id, attempt, status, summary) VALUES ('old-1', 'owner', ?, 'intake', 'chef', 'old-thread', 1, 'done', 'früher')").bind(run!.id).run();
    const listed = await request("/api/deliveries");
    expect(listed.status).toBe(200);
    const steps = (listed.body as { steps: { step: string; label: string }[] }[])[0]!.steps;
    expect(steps).toEqual(expect.arrayContaining([expect.objectContaining({ step: "intake", label: "Eingang" }), expect.objectContaining({ step: "implement" })]));
  });
});
