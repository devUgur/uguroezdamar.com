import { describe, expect, it } from "vitest";
import { creditModelOutcomes, sharesOf } from "../apps/api/src/models/feedback.ts";
import { DEFAULT_MODEL_CONFIG } from "../apps/api/src/models/config.ts";
import { profileOf } from "../apps/api/src/models/capabilities.ts";
import { emptyStats, learnedQuality, loadModelStats, observeVerdict, QUALITY_HALF_LIFE_MS, QUALITY_PRIOR_WEIGHT, resetModelStats } from "../apps/api/src/models/health.ts";
import { profileFor } from "../apps/api/src/models/policy.ts";
import { ModelRouter } from "../apps/api/src/models/router.ts";
import { scoreOf, type Candidate } from "../apps/api/src/models/strategy.ts";
import { recordModelCall, startRun } from "../apps/api/src/usage/ledger.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** ADR 0066, Nachtrag: what the QA said about an implementation moves the quality of the models that wrote it. */

describe("quality learned from verdicts", () => {
  it("starts at the estimate and moves towards the share of accepted work", () => {
    const fresh = emptyStats("nvidia", "m", 0);
    expect(learnedQuality(fresh, 0.7)).toBeCloseTo(0.7);
    let stats = fresh;
    for (let index = 0; index < 4; index += 1) stats = observeVerdict(stats, "accepted", 1, 0);
    // (k · q0 + good) / (k + good + bad) with k = 4: (2.8 + 4) / 8.
    expect(learnedQuality(stats, 0.7)).toBeCloseTo((QUALITY_PRIOR_WEIGHT * 0.7 + 4) / (QUALITY_PRIOR_WEIGHT + 4));
    const sentBack = observeVerdict(observeVerdict(fresh, "rework", 1, 0), "rework", 1, 0);
    expect(learnedQuality(sentBack, 0.7)).toBeCloseTo(2.8 / 6);
    // The owner stepping in and a failed step count less than a rework.
    expect(observeVerdict(fresh, "owner", 1, 0).bad).toBe(0.25);
    expect(observeVerdict(fresh, "failed", 1, 0).bad).toBe(0.5);
  });

  it("forgets with a half-life and credits each model by its share", () => {
    const once = observeVerdict(emptyStats("nvidia", "m", 0), "accepted", 0.25, 0);
    expect(once.good).toBe(0.25);
    expect(observeVerdict(once, "accepted", 0, QUALITY_HALF_LIFE_MS).good).toBeCloseTo(0.125);
    expect(sharesOf([{ provider: "a", model: "x", tokens: 300 }, { provider: "b", model: "y", tokens: 100 }]).map((credit) => credit.share)).toEqual([0.75, 0.25]);
    expect(sharesOf([{ provider: "a", model: "x", tokens: 0 }, { provider: "b", model: "y", tokens: 0 }]).map((credit) => credit.share)).toEqual([0.5, 0.5]);
  });

  it("ranks a model whose work passes above one whose work comes back", () => {
    const provider = DEFAULT_MODEL_CONFIG.providers.nvidia!;
    const candidate = (model: string): Candidate => ({ provider: "nvidia", model, free: true, price: { inputUsdPerM: 0, outputUsdPerM: 0 }, profile: profileOf("nvidia", provider, undefined, "qwen/qwen3-coder-480b-a35b-instruct"), trainsOnData: true, source: "catalog" });
    const need = { profile: profileFor("coder", "balanced", null), withTools: true, promptTokens: 1000, privateContent: false };
    let passes = emptyStats("nvidia", "a", 0);
    let comesBack = emptyStats("nvidia", "b", 0);
    for (let index = 0; index < 3; index += 1) {
      passes = observeVerdict(passes, "accepted", 1, 0);
      comesBack = observeVerdict(comesBack, "rework", 1, 0);
    }
    expect(scoreOf(candidate("a"), passes, need, null)).toBeGreaterThan(scoreOf(candidate("b"), comesBack, need, null));
  });
});

describe("the maintenance sweep credits the QA's verdicts", () => {
  async function seed() {
    const h = apiHarness({});
    const task = async (title: string) => ((await h.request("/api/tasks", { method: "POST", body: { title, description: "x", projectId: "uguroezdamar", acceptanceCriteria: "- y" } })).body as { id: string }).id;
    const thread = (id: string, agent: string, taskId: string) =>
      h.db.prepare("INSERT INTO threads (id, tenant_id, agent_id, project_id, task_id, title, created_by) VALUES (?, 'owner', ?, 'uguroezdamar', ?, 'x', 'test')").bind(id, agent, taskId).run();
    const step = (id: string, run: string, name: string, agent: string, threadId: string, status: string, ago: number) =>
      h.db.prepare("INSERT INTO workflow_steps (id, tenant_id, run_id, step, agent_id, thread_id, attempt, status, started_at, finished_at) VALUES (?, 'owner', ?, ?, ?, ?, 1, ?, unixepoch() - ?, unixepoch())").bind(id, run, name, agent, threadId, status, ago).run();
    const call = async (threadId: string, provider: string, model: string, tokensOut: number) => {
      await recordModelCall(h.env, { tenantId: "owner", runId: `run-${threadId}`, threadId, provider, model, status: "ok", tokensOut, costUsd: 0 });
    };

    // Run A: two models wrote the implementation, the QA passed it.
    // Run B: sent back. Run C: the QA is still at work. Run D: a machine's CLI, no cloud call.
    for (const [run, verdict, qaStatus] of [["A", "pass", "done"], ["B", "changes_requested", "done"], ["C", null, "running"], ["D", "pass", "done"]] as const) {
      const taskId = await task(`Ticket ${run}`);
      await h.db.prepare("INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES (?, 'owner', ?, 'uguroezdamar', 'delivery', 'running', 'qa', 'test')").bind(`wr${run}`, taskId).run();
      await thread(`impl${run}`, "developer", taskId);
      await thread(`qa${run}`, "reviewer", taskId);
      await step(`ws${run}`, `wr${run}`, "implement", "developer", `impl${run}`, "done", 100);
      await step(`wq${run}`, `wr${run}`, "qa", "reviewer", `qa${run}`, qaStatus, 50);
      if (verdict) await h.db.prepare("INSERT INTO task_reviews (id, tenant_id, task_id, reviewer_agent_id, thread_id, status, verdict) VALUES (?, 'owner', ?, 'reviewer', ?, 'completed', ?)").bind(`rv${run}`, taskId, `qa${run}`, verdict).run();
      await startRun(h.env, { id: `run-impl${run}`, tenantId: "owner", agentId: "developer", projectId: "uguroezdamar", threadId: `impl${run}`, kind: "task", startedAt: Date.now() });
    }
    await call("implA", "nvidia", "moonshotai/kimi-k2-instruct", 300);
    await call("implA", "openrouter", "qwen/qwen3-coder:free", 100);
    await call("implB", "nvidia", "meta/llama-3.3-70b-instruct", 200);
    await call("implC", "nvidia", "openai/gpt-oss-120b", 200);
    return h;
  }

  it("once per step, by each model's share, and leaves open work alone", async () => {
    const h = await seed();
    // Three steps decided; the machine step (D) is marked as seen but credits no cloud model.
    expect(await creditModelOutcomes(h.env)).toBe(2);
    const stats = await loadModelStats(h.env, "owner");
    expect(stats.get("nvidia/moonshotai/kimi-k2-instruct")).toMatchObject({ good: 0.75, bad: 0 });
    expect(stats.get("openrouter/qwen/qwen3-coder:free")).toMatchObject({ good: 0.25, bad: 0 });
    expect(stats.get("nvidia/meta/llama-3.3-70b-instruct")).toMatchObject({ good: 0, bad: 1 });
    expect(stats.has("nvidia/openai/gpt-oss-120b")).toBe(false);
    const marker = await h.db.prepare("SELECT outcome FROM model_feedback WHERE step_id = 'wsD'").first<{ outcome: string }>();
    expect(marker?.outcome).toBe("accepted");

    // A second sweep finds nothing new; the open step waits for its QA.
    expect(await creditModelOutcomes(h.env)).toBe(0);
    await h.db.prepare("UPDATE workflow_steps SET status = 'done' WHERE id = 'wqC'").run();
    expect(await creditModelOutcomes(h.env)).toBe(1);
    expect((await loadModelStats(h.env, "owner")).get("nvidia/openai/gpt-oss-120b")).toMatchObject({ good: 0, bad: 0.25 });

    // A new key resets what the provider answers, not what its models' work was worth.
    await resetModelStats(h.env, "owner", "nvidia");
    expect((await loadModelStats(h.env, "owner")).get("nvidia/moonshotai/kimi-k2-instruct")).toMatchObject({ good: 0.75, calls: 0 });

    // The settings page shows the learned quality beside the estimate.
    const health = (await ModelRouter.load(h.env, "owner")).health();
    const kimi = health.find((entry) => entry.model === "moonshotai/kimi-k2-instruct")!;
    expect(kimi.judged).toEqual({ good: 0.75, bad: 0 });
    expect(kimi.quality).toBeGreaterThan(kimi.qualityPrior);
    const llama = health.find((entry) => entry.model === "meta/llama-3.3-70b-instruct")!;
    expect(llama.quality).toBeLessThan(llama.qualityPrior);
  });
});
