import { describe, expect, it } from "vitest";
import { AGENTS } from "../apps/api/src/agents/registry.ts";
import { type Scorecard, scorecard, type StepRow } from "../apps/api/src/evaluation/scorecard.ts";
import { classifyTask } from "../apps/api/src/intelligence/task-intelligence.ts";
import { toolsByName } from "../apps/api/src/tools/registry.ts";
import { FLOWS } from "../apps/api/src/workflow/flows.ts";
import { recordModelCall, startRun } from "../apps/api/src/usage/ledger.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Audit of 02.12.2026, steps 1 and 2. The agents' work is measured on what happened to it, by role, model and place;
 * and what the audit found dead or misleading stays gone.
 */
let next = 0;
const step = (over: Partial<StepRow>): StepRow => ({
  stepId: `s${(next += 1)}`, runId: "r1", kind: "delivery", step: "implement", agentId: "developer", threadId: `t${next}`, attempt: 1, status: "done", summary: null,
  startedAt: 1_000 + next * 100, finishedAt: 1_000 + next * 100 + 600, taskId: "task", title: "Ticket", projectId: "p", provider: "anthropic", model: "claude-sonnet-5-5", seatId: null, costUsd: 0.1, verdict: null,
  ...over,
});

describe("what became of an implementation", () => {
  it("counts by the QA that followed it, per role, model and place", () => {
    const card = scorecard(
      [
        // Run 1: sent back once, then passed.
        step({ runId: "r1" }),
        step({ runId: "r1", step: "qa", agentId: "reviewer", model: "gemini", provider: "google", verdict: "changes_requested", summary: "Test fehlt." }),
        step({ runId: "r1", attempt: 2 }),
        step({ runId: "r1", step: "qa", agentId: "reviewer", model: "gemini", provider: "google", verdict: "pass" }),
        // Run 2: on a machine, passed at once, through a plan.
        step({ runId: "r2", seatId: "node:abc", provider: "claude-code", costUsd: 0 }),
        step({ runId: "r2", step: "qa", agentId: "reviewer", model: "gemini", provider: "google", verdict: "pass" }),
        // Run 3: failed before any QA. Run 4: the QA handed it to the owner. Run 5: still being checked.
        step({ runId: "r3", status: "failed", summary: "Zeitgrenze erreicht." }),
        step({ runId: "r4" }),
        step({ runId: "r4", step: "qa", agentId: "reviewer", model: "gemini", provider: "google", verdict: "needs_human", summary: "Unklar." }),
        step({ runId: "r5" }),
        step({ runId: "r5", step: "qa", agentId: "reviewer", model: "gemini", provider: "google", status: "running" }),
        // Planning is not delivery: it has no QA and is not counted here.
        step({ runId: "r6", kind: "planning", step: "plan", agentId: "product-owner" }),
      ],
      30,
    );

    const cloud = card.implementations.find((group) => group.place === "cloud")!;
    expect(cloud).toMatchObject({ agentId: "developer", model: "anthropic/claude-sonnet-5-5", steps: 5, accepted: 1, rework: 1, failed: 1, owner: 1, open: 1 });
    // One of four decided ones passed without the owner or a second round.
    expect(cloud.firstPass).toBe(0.25);
    expect(cloud.costPerAccepted).toBeCloseTo(0.5);
    expect(cloud.meanMinutes).toBe(10);
    const machine = card.implementations.find((group) => group.place === "machine")!;
    expect(machine).toMatchObject({ model: "claude-code/claude-sonnet-5-5", steps: 1, accepted: 1, firstPass: 1, costPerAccepted: 0 });

    expect(card.reviews).toEqual([{ model: "google/gemini", steps: 5, pass: 2, changes: 1, human: 1, none: 1 }]);
    // What did not pass, newest first, each with the reason someone gave.
    expect(card.misses.map((miss) => [miss.outcome, miss.reason])).toEqual([["owner", "Unklar."], ["failed", "Zeitgrenze erreicht."], ["rework", "Test fehlt."]]);
  });

  it("says nothing where nothing is decided, and names a step without a recorded model", () => {
    const card = scorecard([step({ runId: "x", model: null, provider: null })], 7);
    expect(card.implementations[0]).toMatchObject({ model: "unbekannt", open: 1, firstPass: null, costPerAccepted: null });
    expect(card.misses).toEqual([]);
  });

  it("is served from the tables of real work", async () => {
    const h = apiHarness({});
    const { id: taskId } = (await h.request("/api/tasks", { method: "POST", body: { title: "README erweitern", description: "x", projectId: "uguroezdamar", acceptanceCriteria: "- y" } })).body as { id: string };
    await h.db.prepare("INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES ('wr', 'owner', ?, 'uguroezdamar', 'delivery', 'running', 'qa', 'test')").bind(taskId).run();
    for (const [id, name, agent, thread, at] of [["ws1", "implement", "developer", "th1", 100], ["ws2", "qa", "reviewer", "th2", 50]] as const) {
      await h.db.prepare("INSERT INTO threads (id, tenant_id, agent_id, project_id, task_id, title, created_by) VALUES (?, 'owner', ?, 'uguroezdamar', ?, 'x', 'test')").bind(thread, agent, taskId).run();
      await h.db.prepare("INSERT INTO workflow_steps (id, tenant_id, run_id, step, agent_id, thread_id, attempt, status, started_at, finished_at) VALUES (?, 'owner', 'wr', ?, ?, ?, 1, 'done', unixepoch() - ?, unixepoch())").bind(id, name, agent, thread, at).run();
    }
    await h.db.prepare("INSERT INTO task_reviews (id, tenant_id, task_id, reviewer_agent_id, thread_id, status, verdict) VALUES ('rv', 'owner', ?, 'reviewer', 'th2', 'completed', 'pass')").bind(taskId).run();
    await startRun(h.env, { id: "run", tenantId: "owner", agentId: "developer", projectId: "uguroezdamar", threadId: "th1", kind: "task", startedAt: Date.now() });
    await recordModelCall(h.env, { tenantId: "owner", runId: "run", threadId: "th1", provider: "anthropic", model: "claude-sonnet-5-5", status: "ok", costUsd: 0.04 });

    const card = (await h.request("/api/quality?days=7")).body as Scorecard & { scores: unknown[] };
    expect(card.days).toBe(7);
    expect(card.implementations).toMatchObject([{ agentId: "developer", model: "anthropic/claude-sonnet-5-5", place: "cloud", accepted: 1, firstPass: 1, costUsd: 0.04 }]);
    expect(card.reviews).toMatchObject([{ steps: 1, pass: 1 }]);
    expect(Array.isArray(card.scores)).toBe(true);
  });
});

describe("what the audit found dead or misleading", () => {
  it("has no workflow step that is handled but never reached", () => {
    // The engine handled a planning step "review" that no flow has; the steps a flow names are all there are.
    expect(FLOWS.planning.map((entry) => entry.id)).toEqual(["intake", "design", "plan"]);
    expect(FLOWS.delivery.map((entry) => entry.id)).toEqual(["implement", "qa"]);
  });

  it("gives the tool that writes project notes to a role, so the notes every prompt reads can be written", () => {
    // The planner has it: decisions and conventions are made in planning, and the chef's fixed prompt has a budget.
    expect(AGENTS["product-owner"]!.tools).toContain("memory_save");
    // Every tool a role names exists in the registry.
    for (const agent of Object.values(AGENTS)) expect(toolsByName(agent.tools)).toHaveLength(new Set(agent.tools).size);
  });

  it("derives no limits per ticket that nothing enforces", () => {
    const task = classifyTask({ title: "Sicherheitslücke in der Authentifizierung beheben" });
    expect(task.modelTier).toBe("T4");
    expect([task.maxInputTokens, task.maxOutputTokens, task.maxCostUsd]).toEqual([null, null, null]);
  });
});
