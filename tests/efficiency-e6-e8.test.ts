import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { DEFAULT_MODEL_CONFIG } from "../apps/api/src/models/config.ts";
import { isChatModel } from "../apps/api/src/models/discover.ts";
import { classifyError, emptyStats, observe } from "../apps/api/src/models/health.ts";
import { usageOf } from "../apps/api/src/models/openai-compatible.ts";
import { ModelError } from "../apps/api/src/models/port.ts";
import { addUsage, billedCost } from "../apps/api/src/models/pricing.ts";
import { reviewGap } from "../apps/api/src/work/tasks.ts";
import { apiHarness } from "./_helpers/api-env.ts";

const PROJECT = "uguroezdamar";

describe("the provider's own bill (E7)", () => {
  const wire = { prompt_tokens: 40_000, completion_tokens: 700, prompt_tokens_details: { cached_tokens: 38_000 }, cost: 0.0042 };

  it("is read only from a provider known to send one", () => {
    expect(usageOf(wire, true)).toEqual({ inputTokens: 40_000, outputTokens: 700, cacheReadTokens: 38_000, reportedCostUsd: 0.0042 });
    expect(usageOf(wire)).toEqual({ inputTokens: 40_000, outputTokens: 700, cacheReadTokens: 38_000 });
    expect(usageOf({ ...wire, cost: -1 }, true).reportedCostUsd).toBeUndefined();
    expect(DEFAULT_MODEL_CONFIG.providers.openrouter?.reportsCost).toBe(true);
  });

  it("beats the price list: the safety estimate of 5 $ per million no longer books 50 times the bill", () => {
    const estimate = { costUsd: 0.2175, uncachedUsd: 0.2175 };
    expect(billedCost(usageOf(wire, true), estimate)).toEqual({ costUsd: 0.0042, uncachedUsd: 0.0042, reported: true });
    expect(billedCost(usageOf(wire), estimate)).toEqual({ ...estimate, reported: false });
    // A free model's bill of nought is a bill too.
    expect(billedCost({ inputTokens: 10, outputTokens: 1, reportedCostUsd: 0 }, estimate)).toMatchObject({ costUsd: 0, reported: true });
  });

  it("adds up with a discarded attempt only when both carry a bill", () => {
    const first = { inputTokens: 100, outputTokens: 10, reportedCostUsd: 0.01 };
    expect(addUsage(first, { inputTokens: 50, outputTokens: 5, reportedCostUsd: 0.005 }).reportedCostUsd).toBeCloseTo(0.015, 9);
    expect(addUsage(first, { inputTokens: 50, outputTokens: 5 }).reportedCostUsd).toBeUndefined();
    expect(addUsage(first, undefined).reportedCostUsd).toBe(0.01);
  });
});

describe("a model that cannot take the request (E6)", () => {
  const tooLarge = new ModelError('groq 413: {"error":{"message":"Request too large for model `openai/gpt-oss-120b` in organization `org_x` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Requested 21400"}}', "groq", 413);

  it("is too small for it, not refusing it: the limit the provider names is learned", () => {
    expect(classifyError(tooLarge)).toEqual({ kind: "context", status: 413, limitTokens: 8000 });
    expect(classifyError(new ModelError("x 413: Payload Too Large", "x", 413))).toEqual({ kind: "context", status: 413 });
    const learned = observe(emptyStats("groq", "openai/gpt-oss-120b", 0), { provider: "groq", model: "openai/gpt-oss-120b", ...classifyError(tooLarge), promptTokens: 21_400, at: 1 });
    expect(learned.contextLimit).toBe(8000);
    expect(learned.failed).toBe(0);
    // Without a named limit, the size that did not fit.
    expect(observe(emptyStats("x", "m", 0), { provider: "x", model: "m", kind: "context", promptTokens: 21_400, at: 1 }).contextLimit).toBe(21_400);
  });

  it("waits after two refusals when it never answered, and not when it has", () => {
    const refusal = { provider: "nvidia", model: "fastino/gliner2-pii", kind: "rejected" as const, status: 422, at: 1_000 };
    const once = observe(emptyStats("nvidia", "fastino/gliner2-pii", 1_000), refusal);
    expect(once.cooldownUntil).toBeNull();
    const twice = observe(once, { ...refusal, at: 2_000 });
    expect(twice.cooldownUntil).toBe(2_000 + 6 * 60 * 60 * 1000);

    const proven = observe(emptyStats("deepseek", "deepseek-flash", 1_000), { provider: "deepseek", model: "deepseek-flash", kind: "ok", at: 1_000 });
    const refused = observe(observe(proven, { ...refusal, provider: "deepseek", model: "deepseek-flash" }), { ...refusal, provider: "deepseek", model: "deepseek-flash", at: 2_000 });
    expect(refused.cooldownUntil).toBeNull();
  });

  it("is not listed at all when its name says it is no chat model", () => {
    for (const id of ["fastino/gliner2-pii", "bigcode/starcoder2-15b", "nvidia/ising-calibration-1.5-31b"]) expect(isChatModel(id), id).toBe(false);
    for (const id of ["deepseek/deepseek-v4-flash", "moonshotai/kimi-k3.1-pro", "qwen/qwen3-coder-30b-a3b-instruct"]) expect(isChatModel(id), id).toBe(true);
  });
});

describe("QA by hand only for what can be checked (E8)", () => {
  async function ticket(h: ReturnType<typeof apiHarness>, criteria: string | null) {
    const created = (await h.request("/api/tasks", { method: "POST", body: { projectId: PROJECT, title: "Login", description: "Anmeldung per E-Mail." } })).body as { id: string };
    await h.db.prepare("UPDATE tasks SET status = 'review', acceptance_criteria = ? WHERE id = ?").bind(criteria, created.id).run();
    return created.id;
  }
  const gap = (h: ReturnType<typeof apiHarness>, id: string, criteria: string | null) => reviewGap(h.env as Env, "owner", { id, project_id: PROJECT, acceptance_criteria: criteria });

  it("names what is missing: something to check against, then something to check", async () => {
    const h = apiHarness();
    const bare = await ticket(h, null);
    expect(await gap(h, bare, null)).toContain("weder Abnahmekriterien noch Prüfaussagen");
    const withCriteria = await ticket(h, "Login klappt");
    expect(await gap(h, withCriteria, "Login klappt")).toContain("noch keinen Pull Request");

    await h.db.prepare("INSERT INTO work_links (id, tenant_id, task_id, project_id, kind, ref, action, source) VALUES ('l1', 'owner', ?, ?, 'pull_request', '7', 'ref', 'branch')").bind(withCriteria, PROJECT).run();
    expect(await gap(h, withCriteria, "Login klappt")).toBeNull();
  });

  it("answers the request with the reason and leaves the ticket where it was", async () => {
    const h = apiHarness();
    const id = await ticket(h, null);
    const answer = await h.request(`/api/tasks/${id}/review`, { method: "POST" });
    expect(answer.status).toBe(409);
    expect((answer.body as { error: string }).error).toContain("weder Abnahmekriterien noch Prüfaussagen");
    expect(await h.db.prepare("SELECT status FROM tasks WHERE id = ?").bind(id).first<{ status: string }>()).toEqual({ status: "review" });
    expect(await h.db.prepare("SELECT COUNT(*) AS n FROM task_reviews WHERE task_id = ?").bind(id).first<{ n: number }>()).toEqual({ n: 0 });
  });
});
