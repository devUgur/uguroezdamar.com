import { timingSafeEqual } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import api from "../apps/api/src/index.ts";
import type { Env } from "../apps/api/src/env.ts";
import { isFreeModel, parameterCount, profileOf, qualityOf } from "../apps/api/src/models/capabilities.ts";
import { DEFAULT_MODEL_CONFIG } from "../apps/api/src/models/config.ts";
import { factsOf } from "../apps/api/src/models/discover.ts";
import { classifyError, emptyStats, learnedQuality, observe, reliability, sampleBeta, type ModelStats } from "../apps/api/src/models/health.ts";
import { profileFor } from "../apps/api/src/models/policy.ts";
import { busyMessage, busyWaitMs, ModelError, MODELS_BUSY, NO_CAPABLE_MODEL } from "../apps/api/src/models/port.ts";
import { ModelRouter, priceOf } from "../apps/api/src/models/router.ts";
import { BELOW_FLOOR, FLOOR_MARGIN, planRoute, PROBATION, workFloor, type Candidate } from "../apps/api/src/models/strategy.ts";
import { runMaintenance } from "../apps/api/src/maintenance.ts";
import { pgliteSql } from "../apps/api/src/node/postgres.ts";
import { sqliteD1 } from "./_helpers/sqlite-d1.ts";

(crypto.subtle as unknown as { timingSafeEqual?: unknown }).timingSafeEqual ??= (a: ArrayBuffer, b: ArrayBuffer) => timingSafeEqual(Buffer.from(a), Buffer.from(b));

const SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";
const NVIDIA_KEY = "nvapi-test-key-1234";
const OPENROUTER_KEY = "sk-or-test-key-5678";
const providers = DEFAULT_MODEL_CONFIG.providers;

function setup(overrides: Partial<Env> = {}) {
  // API_TEST_SQL=postgres (pnpm test:pg) runs the same tests on Postgres (ADR 0045).
  const db = process.env.API_TEST_SQL === "postgres" ? pgliteSql() : sqliteD1();
  const env = {
    API_SERVICE_TOKEN: "service-token",
    API_ENV: "test",
    DEFAULT_REPO: "devUgur/uguroezdamar.com",
    GITHUB_OWNERS: "devUgur",
    STORAGE: { d1: "test", d1Region: "test", kv: "test", r2: "test" },
    PROVIDER_KEYS_SECRET: SECRET,
    DB: db,
    CONFIG: { get: async () => null },
    AGENTS: { get: () => ({}) },
    OFFICE: { get: () => ({ recordEvent: async () => undefined }) },
    HUB: { get: () => ({ broadcast: async () => undefined }) },
    AI: { run: async () => ({ response: "von Workers AI" }) },
    ...overrides,
  } as unknown as Env;

  async function call(path: string, init: { method?: string; body?: unknown; scopes?: string } = {}) {
    const response = await api.fetch(
      new Request(`https://api.test${path}`, {
        method: init.method ?? "GET",
        headers: {
          authorization: "Bearer service-token",
          "content-type": "application/json",
          "x-portal-actor": "owner@test",
          ...(init.scopes ? { "x-portal-scopes": init.scopes } : {}),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }),
      env,
      {} as ExecutionContext,
    );
    return { status: response.status, body: (await response.json()) as never };
  }
  return { db, env, call };
}

const answer = (text: string) => new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: text } }], usage: { prompt_tokens: 10, completion_tokens: 3 } }), { status: 200, headers: { "content-type": "application/json" } });

/** A provider stand-in: model lists per host, and a chat answer chosen per model. */
function stubProviders(chat: (model: string, host: string) => Response) {
  const calls: { host: string; model: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.pathname.endsWith("/models")) {
      const ids = url.host === "integrate.api.nvidia.com" ? ["meta/llama-3.3-70b-instruct", "moonshotai/kimi-k2-instruct", "nvidia/llama-3.1-nemoguard-8b-content-safety", "nvidia/nv-embedqa-e5-v5"] : ["deepseek/deepseek-r1:free", "qwen/qwen3-235b-a22b:free", "anthropic/claude-sonnet-5-5"];
      return new Response(JSON.stringify({ data: ids.map((id) => ({ id })) }), { status: 200, headers: { "content-type": "application/json" } });
    }
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ host: url.host, model: String(body.model), body });
    return chat(String(body.model), url.host);
  }));
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

const candidate = (provider: string, model: string, extra: Partial<Candidate> = {}): Candidate => ({
  provider,
  model,
  free: isFreeModel(providers[provider], model),
  price: priceOf(providers[provider], undefined, model),
  profile: profileOf(provider, providers[provider], undefined, model),
  trainsOnData: providers[provider]?.trainsOnData !== false,
  source: "catalog",
  ...extra,
});

describe("NVIDIA needs only a key", () => {
  it("knows the fixed address and treats every model as free", () => {
    expect(providers.nvidia).toMatchObject({ baseUrl: "https://integrate.api.nvidia.com/v1", kind: "openai-compatible", free: "all", discoverModels: true });
    expect(priceOf(providers.nvidia, undefined, "meta/llama-3.3-70b-instruct")).toEqual({ inputUsdPerM: 0, outputUsdPerM: 0 });
  });

  it("saves the key, lists its chat models at NVIDIA and leaves guards and embeddings out", async () => {
    const calls = stubProviders(() => answer("x"));
    const { call } = setup();
    const saved = (await call("/api/providers/nvidia/key", { method: "PUT", body: { apiKey: NVIDIA_KEY }, scopes: "providers:write" })) as { status: number; body: { credential: { ok: boolean; models: string[] } } };
    expect(saved.status).toBe(200);
    expect(saved.body.credential.ok).toBe(true);
    expect(saved.body.credential.models).toEqual(["meta/llama-3.3-70b-instruct", "moonshotai/kimi-k2-instruct"]);
    expect(calls).toEqual([]);
    const catalog = (await call("/api/models")).body as { providers: { id: string; available: boolean; free: string; models: { id: string; free: boolean }[] }[] };
    const nvidia = catalog.providers.find((provider) => provider.id === "nvidia");
    expect(nvidia).toMatchObject({ available: true, free: "all" });
    expect(nvidia?.models.every((model) => model.free)).toBe(true);
  });
});

describe("free rules and prices", () => {
  it("counts OpenRouter's :free models at 0 $ and its other models at the safe default", () => {
    expect(isFreeModel(providers.openrouter, "deepseek/deepseek-r1:free")).toBe(true);
    expect(isFreeModel(providers.openrouter, "anthropic/claude-sonnet-5-5")).toBe(false);
    expect(priceOf(providers.openrouter, undefined, "deepseek/deepseek-r1:free")).toEqual({ inputUsdPerM: 0, outputUsdPerM: 0 });
    expect(priceOf(providers.openrouter, undefined, "anthropic/claude-sonnet-5-5").inputUsdPerM).toBeGreaterThan(0);
  });

  it("never calls Modal's own GPUs free, although their token price is 0", () => {
    expect(isFreeModel(providers.modal, providers.modal!.models[0]!.id)).toBe(false);
    expect(providers.modal?.autoRoute).toBe(false);
  });
});

describe("Z.ai (GLM)", () => {
  const zai = providers.zai!;
  it("counts exactly its three flash models free, and GLM-5.3-Flash, which is billed, not", () => {
    for (const id of ["glm-4.7-flash", "glm-4.5-flash", "glm-4.6v-flash"]) expect(isFreeModel(zai, id)).toBe(true);
    for (const id of ["glm-5.3-flash", "glm-5.4", "glm-4.5-air"]) expect(isFreeModel(zai, id)).toBe(false);
    expect(priceOf(zai, undefined, "glm-4.7-flash")).toEqual({ inputUsdPerM: 0, outputUsdPerM: 0 });
    // An unknown GLM costs what the dearest listed one does, never the generic default.
    expect(priceOf(zai, undefined, "glm-6").inputUsdPerM).toBe(1.4);
    expect(zai.baseUrl).toBe("https://api.z.ai/api/paas/v4");
  });

  it("reads Z.ai's empty account (429, code 1113) as no credit and its 1302 as a limit", () => {
    expect(classifyError(new ModelError('zai 429: {"error":{"code":"1113","message":"Insufficient balance or no resource package. Please recharge."}}', "zai", 429)).kind).toBe("billing");
    expect(classifyError(new ModelError('zai 429: {"error":{"code":"1302","message":"Rate limit reached for requests"}}', "zai", 429)).kind).toBe("rate_limit");
  });

  it("answers in free mode with a free GLM and sends no tool_choice other than auto", async () => {
    const calls = stubProviders((model) => answer(`von ${model}`));
    const { call, env } = setup({ AI: { run: async () => { throw new Error("Workers AI ist gerade nicht erreichbar"); } } } as Partial<Env>);
    expect((await call("/api/providers/zai/key", { method: "PUT", body: { apiKey: "zai-test-key-0000" }, scopes: "providers:write" })).status).toBe(200);
    await call("/api/models/routing", { method: "PUT", body: { mode: "free" }, scopes: "providers:write" });
    const router = await ModelRouter.load(env, "owner", { random: () => 0.5 });
    const tools = [{ name: "t", description: "", parameters: { type: "object" } }];
    const result = await router.chat("coder", { messages: [{ role: "user", content: "x" }], tools });
    expect(result.target.provider).toBe("zai");
    expect(["glm-4.7-flash", "glm-4.5-flash", "glm-4.6v-flash"]).toContain(result.target.model);
    expect(result.costUsd).toBe(0);
    expect(calls.every((entry) => entry.host === "api.z.ai")).toBe(true);

    // The last step of a loop must answer in words: Z.ai knows only "auto", so it gets no tools instead of "none".
    calls.length = 0;
    await router.chat("coder", { messages: [{ role: "user", content: "x" }], tools, toolChoice: "none" });
    expect(calls[0]?.body.tools).toBeUndefined();
    expect(calls[0]?.body.tool_choice).toBeUndefined();
  });
});

describe("capabilities from the name", () => {
  it("reads sizes and ranks known strong models above small unknown ones", () => {
    expect(parameterCount("qwen/qwen3-235b-a22b:free")).toBe(235);
    expect(parameterCount("meta/llama-3.1-8b-instruct")).toBe(8);
    expect(qualityOf("moonshotai/kimi-k2-instruct")).toBeGreaterThan(qualityOf("meta/llama-3.1-8b-instruct"));
    expect(qualityOf("some-lab/unknown-405b")).toBeGreaterThan(qualityOf("some-lab/unknown-7b"));
    expect(profileOf("groq", providers.groq, undefined, "llama-3.3-70b-versatile").speed).toBeGreaterThan(profileOf("together", providers.together, undefined, "llama-3.3-70b-versatile").speed);
  });
});

describe("busy models", () => {
  it("names the wait in whole minutes, between five minutes and an hour, and reads it back", () => {
    expect(busyMessage("coder", 90_000, "")).toContain("frühestens wieder in 5 min");
    expect(busyWaitMs(busyMessage("coder", 7.5 * 60_000, ""))).toBe(8 * 60_000);
    expect(busyWaitMs(busyMessage("coder", 3 * 3_600_000, ""))).toBe(60 * 60_000);
    expect(busyWaitMs(`Das Modell hat nicht geantwortet: ${MODELS_BUSY} für "coder"`)).toBe(5 * 60_000);
    expect(busyWaitMs("All models for \"coder\" failed.")).toBeNull();
  });
});

describe("learned health", () => {
  const start = Date.UTC(2026, 11, 3, 12);
  it("opens a circuit after a rate limit, doubles it per failure in a row and honours Retry-After", () => {
    let stats = emptyStats("nvidia", "m", start);
    stats = observe(stats, { provider: "nvidia", model: "m", kind: "rate_limit", status: 429, at: start });
    expect(stats.cooldownUntil).toBe(start + 30_000);
    stats = observe(stats, { provider: "nvidia", model: "m", kind: "rate_limit", status: 429, at: start + 31_000 });
    expect(stats.cooldownUntil).toBe(start + 31_000 + 60_000);
    stats = observe(stats, { provider: "nvidia", model: "m", kind: "rate_limit", status: 429, retryAfterMs: 600_000, at: start + 100_000 });
    expect(stats.cooldownUntil).toBe(start + 100_000 + 600_000);
    stats = observe(stats, { provider: "nvidia", model: "m", kind: "ok", latencyMs: 2_000, at: start + 800_000 });
    expect(stats).toMatchObject({ cooldownUntil: null, streak: 0, latencyMs: 2_000 });
  });

  it("lets old evidence fade with a half-life of three days", () => {
    const failed = observe(emptyStats("a", "m", start), { provider: "a", model: "m", kind: "outage", at: start });
    const later = observe(failed, { provider: "a", model: "m", kind: "ok", at: start + 3 * 24 * 3600 * 1000 });
    expect(later.failed).toBeCloseTo(0.5);
    expect(reliability(later)).toBeGreaterThan(reliability(failed));
  });

  it("learns a context window and a missing tool ability from refusals, without counting them as outages", () => {
    const tooLong = classifyError(new ModelError("groq 400: Please reduce the length of the messages", "groq", 400));
    expect(tooLong.kind).toBe("context");
    const stats = observe(emptyStats("groq", "m", start), { provider: "groq", model: "m", ...tooLong, promptTokens: 9_000, at: start });
    expect(stats).toMatchObject({ contextLimit: 9_000, failed: 0, cooldownUntil: null });
    expect(classifyError(new ModelError("x 400: tools are not supported for this model", "x", 400)).kind).toBe("no_tools");
    expect(classifyError(new ModelError("x 401: invalid key", "x", 401)).kind).toBe("auth");
  });

  it("draws Beta samples around the posterior mean", () => {
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const draws = Array.from({ length: 4_000 }, () => sampleBeta(9, 3, random));
    expect(draws.reduce((sum, value) => sum + value, 0) / draws.length).toBeCloseTo(0.75, 1);
  });
});

describe("strategy", () => {
  const now = Date.UTC(2026, 11, 3, 12);
  const need = { profile: profileFor("coder", "balanced"), withTools: true, promptTokens: 2_000, privateContent: false };
  const base = { stats: new Map<string, ModelStats>(), need, paidFallback: false, explore: false, now, random: Math.random };

  it("free mode keeps paid models out unless the owner allows them as a last resort", () => {
    const candidates = [candidate("anthropic", "claude-sonnet-5-5"), candidate("nvidia", "moonshotai/kimi-k2-instruct"), candidate("openrouter", "qwen/qwen3-235b-a22b:free")];
    const strict = planRoute({ ...base, mode: "free", candidates });
    expect(strict.targets.map((target) => target.provider)).toEqual(["nvidia", "openrouter"]);
    expect(strict.skipped[0]).toMatchObject({ provider: "anthropic", reason: "kostenpflichtig (Free-Modus)" });
    const fallback = planRoute({ ...base, mode: "free", candidates, paidFallback: true });
    expect(fallback.targets.at(-1)?.provider).toBe("anthropic");
  });

  it("puts proven work first in a step of work and lowers the floor to the best proven model (PL1)", () => {
    // 07.12.2026 on dev: DeepSeek V4 Pro had the only accepted work, but its judged rounds put it at 0.37, under the
    // developer's floor; the free models that never delivered kept their estimate and went first.
    const proven = candidate("deepseek", "deepseek-v4-pro");
    const unproven = candidate("nvidia", "moonshotai/kimi-k3.1-pro");
    const weak = candidate("workers-ai", "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
    const stats = new Map<string, ModelStats>([
      ["deepseek/deepseek-v4-pro", { ...emptyStats("deepseek", "deepseek-v4-pro", now), good: 5, bad: 14 }],
      ["workers-ai/@cf/meta/llama-3.3-70b-instruct-fp8-fast", { ...emptyStats("workers-ai", "@cf/meta/llama-3.3-70b-instruct-fp8-fast", now), good: 0, bad: 20 }],
    ]);
    const work = { ...need, floor: true };
    const quality = learnedQuality(stats.get("deepseek/deepseek-v4-pro"), proven.profile.quality);
    expect(quality).toBeLessThan(work.profile.minQuality);
    expect(workFloor([proven, unproven, weak], stats, work)).toBeCloseTo(quality - FLOOR_MARGIN);

    const plan = planRoute({ ...base, mode: "auto", stats, need: work, candidates: [unproven, weak, proven] });
    expect(plan.targets.map((target) => target.provider)).toEqual(["deepseek", "nvidia"]);
    expect(plan.skipped.find((entry) => entry.provider === "workers-ai")?.reason).toContain(BELOW_FLOOR);

    // On probation (one of five steps, when exploring) the unproven model may go first; a conversation keeps the score order.
    const probation = planRoute({ ...base, mode: "auto", stats, need: work, candidates: [unproven, proven], explore: true, random: () => PROBATION / 2 });
    expect(probation.targets.map((target) => target.provider)).toContain("nvidia");
    expect(workFloor([unproven], stats, work)).toBe(work.profile.minQuality);
  });

  it("auto ranks a strong model above a weak one for the coder, and a waiting model last", () => {
    const strong = candidate("nvidia", "qwen/qwen3-coder-480b-a35b-instruct");
    const weak = candidate("nvidia", "meta/llama-3.1-8b-instruct");
    const limited = candidate("openrouter", "moonshotai/kimi-k2:free");
    const stats = new Map<string, ModelStats>([["openrouter/moonshotai/kimi-k2:free", { ...emptyStats("openrouter", "moonshotai/kimi-k2:free", now), cooldownUntil: now + 60_000 }]]);
    const plan = planRoute({ ...base, stats, mode: "auto", candidates: [weak, limited, strong] });
    expect(plan.targets.map((target) => target.model)).toEqual([strong.model, weak.model, limited.model]);
    expect(plan.targets[2]?.note).toContain("wartet bis");
  });

  it("keeps an explicit choice first and private content away from evaluating providers", () => {
    const pinned = candidate("workers-ai", "@cf/meta/llama-3.1-8b-instruct-fast", { source: "pinned" });
    const plan = planRoute({ ...base, mode: "free", need: { ...need, privateContent: true }, candidates: [candidate("nvidia", "moonshotai/kimi-k2-instruct"), pinned] });
    expect(plan.targets.map((target) => target.provider)).toEqual(["workers-ai"]);
    expect(plan.skipped[0]?.provider).toBe("nvidia");
  });

  it("leaves a model below the role's floor out of a step of work, unless it was chosen", () => {
    const weak = candidate("workers-ai", "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
    const strong = candidate("gemini", "gemini-flash-latest");
    const planner = { ...need, profile: profileFor("planner-strong", "balanced") };
    const conversation = planRoute({ ...base, mode: "manual", need: planner, candidates: [strong, weak] });
    expect(conversation.targets.map((target) => target.provider)).toEqual(["gemini", "workers-ai"]);
    const work = planRoute({ ...base, mode: "manual", need: { ...planner, floor: true }, candidates: [strong, weak] });
    expect(work.targets.map((target) => target.provider)).toEqual(["gemini"]);
    expect(work.skipped[0]).toMatchObject({ provider: "workers-ai", reason: expect.stringContaining(BELOW_FLOOR) });
    const chosen = planRoute({ ...base, mode: "manual", need: { ...planner, floor: true }, candidates: [{ ...weak, source: "pinned" }] });
    expect(chosen.targets.map((target) => target.provider)).toEqual(["workers-ai"]);
    // Text only: the floor guards work with tools.
    expect(planRoute({ ...base, mode: "manual", need: { ...planner, floor: true, withTools: false }, candidates: [weak] }).targets).toHaveLength(1);
  });

  it("spreads the first attempts over providers, so one exhausted account does not take them all", () => {
    const nvidia = ["moonshotai/kimi-k2-instruct", "qwen/qwen3-coder-480b-a35b-instruct", "openai/gpt-oss-120b"].map((model) => candidate("nvidia", model));
    const plan = planRoute({ ...base, mode: "auto", candidates: [...nvidia, candidate("openrouter", "z-ai/glm-4.6:free")] });
    expect(plan.targets.slice(0, 3).map((target) => target.provider)).toContain("openrouter");
  });
});

describe("router for a step of work", () => {
  const tools = [{ name: "t", description: "", parameters: {} }];

  it("says no capable model is reachable instead of handing the step to a weak one", async () => {
    stubProviders(() => answer("x"));
    const { env } = setup();
    const router = await ModelRouter.load(env, "owner", { random: () => 0.5 });
    // No key for Claude or Gemini: only Workers AI's Llama is left, below the planner's floor.
    await expect(router.chat("planner-strong", { messages: [{ role: "user", content: "Entwirf" }], tools }, { floor: true })).rejects.toThrow(NO_CAPABLE_MODEL);
    // A conversation still gets an answer from it.
    expect((await router.chat("planner-strong", { messages: [{ role: "user", content: "Hallo" }], tools })).target.provider).toBe("workers-ai");
  });

  it("lets a strong catalog model with a key stand in when the manual chain runs dry above the floor", async () => {
    const calls = stubProviders((model) => answer(`von ${model}`));
    const { call, env } = setup();
    await call("/api/providers/nvidia/key", { method: "PUT", body: { apiKey: NVIDIA_KEY }, scopes: "providers:write" });
    const router = await ModelRouter.load(env, "owner", { random: () => 0.5 });
    const result = await router.chat("planner-strong", { messages: [{ role: "user", content: "Entwirf" }], tools }, { floor: true });
    expect(result.target.provider).toBe("nvidia");
    expect(calls.every((entry) => entry.host === "integrate.api.nvidia.com")).toBe(true);
  });
});

describe("simple steps ask free models first", () => {
  const PAID = { provider: "openrouter", model: "anthropic/claude-sonnet-5-5" };
  const step = { messages: [{ role: "user" as const, content: "Fasse das zusammen" }] };
  async function routerWith(overrides: Partial<Env> = {}) {
    const { call, env } = setup(overrides);
    for (const [id, apiKey] of [["nvidia", NVIDIA_KEY], ["openrouter", OPENROUTER_KEY]] as const) await call(`/api/providers/${id}/key`, { method: "PUT", body: { apiKey }, scopes: "providers:write" });
    return ModelRouter.load(env, "owner", { random: () => 0.5 });
  }

  it("answers a T1 ticket and a side call of the cheap role at 0 $, in manual mode and without a setting", async () => {
    const calls = stubProviders((model) => answer(`von ${model}`));
    const router = await routerWith();
    for (const options of [{ tier: "T1" }, {}]) {
      const result = await router.chat("worker-cheap", step, options);
      expect(result.costUsd).toBe(0);
      expect(result.priceSource).toBe("free");
    }
    expect(calls.some((entry) => entry.model === PAID.model)).toBe(false);
  });

  it("hands the step to a paid model after three free ones failed, instead of trying every free model", async () => {
    let workersAi = 0;
    const calls = stubProviders((model) => (model === PAID.model ? answer("bezahlt") : new Response('{"error":"rate"}', { status: 429 })));
    const router = await routerWith({ AI: { run: async () => { workersAi += 1; throw new ModelError("überlastet", "workers-ai", 503); } } } as Partial<Env>);
    const result = await router.chat("worker-cheap", step, { tier: "T0" });
    expect(result.target).toMatchObject(PAID);
    expect(calls.filter((entry) => entry.model !== PAID.model).length + workersAi).toBe(3);
  });

  it("cheap first: in free mode with the paid last resort, a paid model answers after three free ones failed (ADR 0083)", async () => {
    let workersAi = 0;
    const calls = stubProviders((model, host) => (host === "openrouter.ai" && !model.endsWith(":free") ? answer("bezahlt") : new Response('{"error":"rate"}', { status: 429 })));
    const { call, env } = setup({ AI: { run: async () => { workersAi += 1; throw new ModelError("überlastet", "workers-ai", 503); } } } as Partial<Env>);
    for (const [id, apiKey] of [["nvidia", NVIDIA_KEY], ["openrouter", OPENROUTER_KEY]] as const) await call(`/api/providers/${id}/key`, { method: "PUT", body: { apiKey }, scopes: "providers:write" });
    await call("/api/models/routing", { method: "PUT", body: { mode: "free", paidFallback: true }, scopes: "providers:write" });
    const router = await ModelRouter.load(env, "owner", { random: () => 0.5 });
    // A coder step of class T2: not simple, yet the tenant's setting asks the free models first and only three of them.
    const result = await router.chat("coder", step, { tier: "T2" });
    expect(result.priceSource).not.toBe("free");
    const free = calls.filter((entry) => entry.host !== "openrouter.ai" || entry.model.endsWith(":free")).length + workersAi;
    expect(free).toBe(3);
  });

  it("leaves the owner's choice and the demanding classes as they were", async () => {
    const calls = stubProviders((model) => answer(`von ${model}`));
    const router = await routerWith({ AI: { run: async () => { throw new ModelError("überlastet", "workers-ai", 503); } } } as Partial<Env>);
    const chosen = await router.chat("worker-cheap", step, { tier: "T1", preferred: PAID });
    expect(chosen.target).toMatchObject(PAID);
    // A T3 step in manual mode keeps to the role's own chain: no model of the catalog stands in, free or paid.
    calls.length = 0;
    await expect(router.chat("worker-cheap", step, { tier: "T3" })).rejects.toBeInstanceOf(ModelError);
    expect(calls).toHaveLength(0);
  });
});

describe("router with a spent budget (freeOnly)", () => {
  it("answers only on free models, even in manual mode and against a paid model chosen for the thread", async () => {
    const calls = stubProviders((model) => answer(`von ${model}`));
    const { call, env } = setup();
    for (const [id, apiKey] of [["nvidia", NVIDIA_KEY], ["openrouter", OPENROUTER_KEY]] as const) await call(`/api/providers/${id}/key`, { method: "PUT", body: { apiKey }, scopes: "providers:write" });
    const router = await ModelRouter.load(env, "owner", { random: () => 0.5 });
    const paid = { provider: "openrouter", model: "anthropic/claude-sonnet-5-5" };
    expect(router.offers(paid)).toBe(true);

    const result = await router.chat("coder", { messages: [{ role: "user", content: "Hallo" }] }, { freeOnly: true, pinned: paid, preferred: paid });
    expect(result.costUsd).toBe(0);
    expect(result.priceSource).toBe("free");
    expect(calls.some((entry) => entry.model === paid.model)).toBe(false);

    // Without the budget limit the thread's choice answers again.
    const chosen = await router.chat("coder", { messages: [{ role: "user", content: "Hallo" }] }, { pinned: paid });
    expect(chosen.target).toMatchObject(paid);
  });

  it("waits instead of failing when no free model may take the step", async () => {
    stubProviders(() => new Response('{"error":"rate"}', { status: 429 }));
    const { call, env } = setup({ AI: { run: async () => { throw new ModelError("überlastet", "workers-ai", 503); } } } as Partial<Env>);
    await call("/api/providers/openrouter/key", { method: "PUT", body: { apiKey: OPENROUTER_KEY }, scopes: "providers:write" });
    const router = await ModelRouter.load(env, "owner", { random: () => 0.5 });
    // A private project: the free models of OpenRouter may not see it, so no free model is allowed that answers.
    const error = await router.chat("coder", { messages: [{ role: "user", content: "x" }] }, { freeOnly: true, privateContent: true }).catch((caught: unknown) => caught as ModelError);
    expect(error).toBeInstanceOf(ModelError);
    expect((error as ModelError).message).toContain(MODELS_BUSY);
    expect(busyWaitMs((error as ModelError).message)).not.toBeNull();
  });
});

describe("router in free mode", () => {
  it("tries the free models of all keyed providers, moves on after a rate limit and remembers it for the next step", async () => {
    const calls = stubProviders((model, host) => (host === "integrate.api.nvidia.com" ? new Response('{"error":"rate"}', { status: 429, headers: { "retry-after": "120" } }) : answer(`von ${model}`)));
    const { call, env } = setup();
    for (const [id, apiKey] of [["nvidia", NVIDIA_KEY], ["openrouter", OPENROUTER_KEY]] as const) {
      expect((await call(`/api/providers/${id}/key`, { method: "PUT", body: { apiKey }, scopes: "providers:write" })).status).toBe(200);
    }
    expect((await call("/api/models/routing", { method: "PUT", body: { mode: "free", priority: "quality" } })).status).toBe(403);
    const saved = (await call("/api/models/routing", { method: "PUT", body: { mode: "free", priority: "quality", maxAttempts: 5 }, scopes: "providers:write" })) as { status: number; body: { mode: string } };
    expect(saved.body.mode).toBe("free");

    const router = await ModelRouter.load(env, "owner", { random: () => 0.5 });
    const result = await router.chat("coder", { messages: [{ role: "user", content: "Hallo" }] });
    expect(result.costUsd).toBe(0);
    expect(result.priceSource).toBe("free");
    expect(result.target.provider).not.toBe("anthropic");
    expect(calls.every((entry) => entry.host === "integrate.api.nvidia.com" || entry.host === "openrouter.ai")).toBe(true);
    // OpenRouter only got free models; its paid Claude never.
    expect(calls.filter((entry) => entry.host === "openrouter.ai").every((entry) => entry.model.endsWith(":free"))).toBe(true);
    // Effort comes from the role's profile and goes to OpenRouter in its own field.
    expect(calls.find((entry) => entry.host === "openrouter.ai")?.body.reasoning).toEqual({ effort: "medium" });

    const health = (await call("/api/models/health")).body as { health: { provider: string; cooldownUntil: number | null }[]; preview: { alias: string; targets: { provider: string; note: string }[] }[] };
    const nvidia = health.health.filter((entry) => entry.provider === "nvidia");
    if (calls.some((entry) => entry.host === "integrate.api.nvidia.com")) expect(nvidia.every((entry) => entry.cooldownUntil !== null)).toBe(true);

    // The next step starts where the last one succeeded: no NVIDIA model before the free OpenRouter ones.
    calls.length = 0;
    const next = await (await ModelRouter.load(env, "owner", { random: () => 0.5 })).chat("coder", { messages: [{ role: "user", content: "Weiter" }] });
    expect(next.target.provider).toBe("openrouter");
    expect(calls[0]?.host).toBe("openrouter.ai");
    expect(health.preview.find((entry) => entry.alias === "coder")?.targets.every((target) => target.provider !== "anthropic")).toBe(true);
  });

  it("goes on to the next provider when one refuses a request it cannot serve", async () => {
    stubProviders((model, host) => (host === "integrate.api.nvidia.com" ? new Response('{"error":"tools are not supported"}', { status: 400 }) : answer(`von ${model}`)));
    const { call, env } = setup();
    for (const [id, apiKey] of [["nvidia", NVIDIA_KEY], ["openrouter", OPENROUTER_KEY]] as const) await call(`/api/providers/${id}/key`, { method: "PUT", body: { apiKey }, scopes: "providers:write" });
    await call("/api/models/routing", { method: "PUT", body: { mode: "free" }, scopes: "providers:write" });
    const router = await ModelRouter.load(env, "owner", { random: () => 0.99 });
    const result = await router.chat("coder", { messages: [{ role: "user", content: "x" }], tools: [{ name: "t", description: "", parameters: {} }] });
    expect(result.target.provider).toBe("openrouter");
  });

  it("books what OpenRouter says the call cost, not the safety estimate for a model without a listed price (E7)", async () => {
    const billed = (model: string) => new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: `von ${model}` } }], usage: { prompt_tokens: 40_000, completion_tokens: 700, cost: 0.0042 } }), { status: 200, headers: { "content-type": "application/json" } });
    stubProviders((model) => billed(model));
    const { call, env } = setup();
    await call("/api/providers/openrouter/key", { method: "PUT", body: { apiKey: OPENROUTER_KEY }, scopes: "providers:write" });
    const router = await ModelRouter.load(env, "owner", { random: () => 0.5 });
    const result = await router.chat("coder", { messages: [{ role: "user", content: "x" }] }, { pinned: { provider: "openrouter", model: "anthropic/claude-sonnet-5-5" } });
    expect(result.target).toMatchObject({ provider: "openrouter", model: "anthropic/claude-sonnet-5-5" });
    expect(result).toMatchObject({ priceSource: "reported", costUsd: 0.0042, uncachedUsd: 0.0042 });
  });

  it("keeps trying a provider whose models were retired, because a gone model says nothing about its account (07.12.2026)", async () => {
    // NVIDIA retired two models (410 Gone); before, two failures left the whole provider out and its working model untried.
    const gone = () => new Response('{"status":410,"title":"Gone","detail":"The model has reached its end of life"}', { status: 410 });
    const calls = stubProviders((model, host) => (host === "integrate.api.nvidia.com" && model !== "meta/llama-3.3-70b-instruct" ? gone() : answer(`von ${model}`)));
    const { call, env } = setup({ AI: { run: async () => { throw new Error("Workers AI ist gerade nicht erreichbar"); } } } as Partial<Env>);
    await call("/api/providers/nvidia/key", { method: "PUT", body: { apiKey: NVIDIA_KEY }, scopes: "providers:write" });
    await call("/api/models/routing", { method: "PUT", body: { mode: "free" }, scopes: "providers:write" });
    expect(classifyError(new ModelError("Gone", "nvidia", 410)).kind).toBe("not_found");

    const result = await (await ModelRouter.load(env, "owner", { random: () => 0.5 })).chat("coder", { messages: [{ role: "user", content: "x" }] });
    expect(result.target).toMatchObject({ provider: "nvidia", model: "meta/llama-3.3-70b-instruct" });
    expect(calls.filter((entry) => entry.host === "integrate.api.nvidia.com").length).toBeGreaterThanOrEqual(3);
  });

  it("keeps trying Gemini after a 429, because its limits count per model (07.12.2026)", async () => {
    // Two Gemini models without free quota answered 429; before, that took all of Gemini out of the step and its flash
    // models, which had quota left, were never tried.
    const quota = (limit: number) => new Response(JSON.stringify([{ error: { code: 429, message: `You exceeded your current quota. Quota exceeded for metric: generate_content_free_tier_requests, limit: ${limit}` } }]), { status: 429 });
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      if (url.pathname.endsWith("/models")) return new Response(JSON.stringify({ data: ["gemini-omni-1.2-flash", "gemini-omni-1.1-flash", "gemini-3.1-flash-live-preview", "gemini-flash-latest"].map((id) => ({ id })) }), { status: 200 });
      const model = String((JSON.parse(String(init?.body ?? "{}")) as { model?: string }).model);
      calls.push(model);
      // The first two models called are out of quota, the third answers.
      return calls.length > 2 ? answer(`von ${model}`) : quota(20);
    }));
    const { call, env } = setup({ AI: { run: async () => { throw new Error("Workers AI ist gerade nicht erreichbar"); } } } as Partial<Env>);
    await call("/api/providers/gemini/key", { method: "PUT", body: { apiKey: "AIza-test-key-0000" }, scopes: "providers:write" });
    await call("/api/models/routing", { method: "PUT", body: { mode: "free" }, scopes: "providers:write" });
    expect(classifyError(new ModelError("gemini 429: ... limit: 0, model: x", "gemini", 429)).kind).toBe("not_found");
    expect(classifyError(new ModelError("gemini 429: ... limit: 20, model: x", "gemini", 429)).kind).toBe("rate_limit");

    const result = await (await ModelRouter.load(env, "owner", { random: () => 0.5 })).chat("coder", { messages: [{ role: "user", content: "x" }] });
    expect(result.target.provider).toBe("gemini");
    expect(calls).toHaveLength(3);
    // A model that only speaks over a WebSocket is no candidate.
    expect(calls).not.toContain("gemini-3.1-flash-live-preview");
  });

  it("reads daily quotas and waits them out to their reset instead of minutes (07.12.2026)", () => {
    const now = Date.UTC(2026, 11, 7, 15, 30);
    const openrouter = classifyError(new ModelError('openrouter 429: {"error":{"message":"Rate limit exceeded: free-models-per-day. Add 10 credits"}}', "openrouter", 429), now);
    expect(openrouter).toMatchObject({ kind: "rate_limit", scope: "free", until: Date.UTC(2026, 11, 8, 0, 0) });
    const geminiDay = classifyError(new ModelError('gemini 429: [{"error":{"code":429,"details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}]', "gemini", 429), now);
    expect(geminiDay).toMatchObject({ kind: "rate_limit", scope: "model", until: Date.UTC(2026, 11, 8, 8, 0) });
    const geminiMinute = classifyError(new ModelError('gemini 429: [{"error":{"details":[{"violations":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}]},{"retryDelay":"34s"}]}}]', "gemini", 429), now);
    expect(geminiMinute).toMatchObject({ kind: "rate_limit", retryAfterMs: 34_000 });
    expect(geminiMinute.until).toBeUndefined();
    // A daily quota outlasts the 30-minute backoff and the six-hour cap of Retry-After.
    const after = observe(emptyStats("openrouter", "x:free", now), { provider: "openrouter", model: "x:free", ...openrouter, at: now });
    expect(after.cooldownUntil).toBe(Date.UTC(2026, 11, 8, 0, 0));
  });

  it("asks one free OpenRouter model per step once its daily free quota is spent, and keeps the wait to the reset (07.12.2026)", async () => {
    // Every other model is gone, so OpenRouter's free models are surely reached; before, each of them spent an attempt.
    const calls = stubProviders((_model, host) => (host === "openrouter.ai" ? new Response('{"error":{"message":"Rate limit exceeded: free-models-per-day"}}', { status: 429 }) : new Response('{"title":"Gone"}', { status: 410 })));
    const { call, env } = setup({ AI: { run: async () => { throw new Error("Workers AI ist gerade nicht erreichbar"); } } } as Partial<Env>);
    for (const [id, apiKey] of [["nvidia", NVIDIA_KEY], ["openrouter", OPENROUTER_KEY]] as const) await call(`/api/providers/${id}/key`, { method: "PUT", body: { apiKey }, scopes: "providers:write" });
    await call("/api/models/routing", { method: "PUT", body: { mode: "free", maxAttempts: 12 }, scopes: "providers:write" });
    for (const word of ["eins", "zwei"]) {
      calls.length = 0;
      const failed = await (await ModelRouter.load(env, "owner", { random: () => 0.5 })).chat("coder", { messages: [{ role: "user", content: word }] }).catch((error: Error) => error);
      expect(failed).toBeInstanceOf(ModelError);
      expect(calls.filter((entry) => entry.host === "openrouter.ai")).toHaveLength(1);
    }
    const health = (await call("/api/models/health")).body as { health: { provider: string; model: string; cooldownUntil: number | null }[] };
    expect(health.health.find((entry) => entry.provider === "openrouter" && entry.model === ":free")?.cooldownUntil).toBeGreaterThan(Date.now() + 60_000);
  });

  it("gives every provider a turn before one gets a third failure in a step (07.12.2026)", async () => {
    // Gemini's limits count per model, so it is never left out as a whole; before, its models took seven of twelve attempts.
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      if (url.pathname.endsWith("/models")) {
        const ids = url.host === "integrate.api.nvidia.com" ? ["moonshotai/kimi-k2-instruct", "deepseek-ai/deepseek-v3.1", "meta/llama-3.1-8b-instruct"] : ["gemini-omni-1.2-flash", "gemini-omni-1.1-flash", "gemini-3.6-flash", "gemini-3.7-flash", "gemini-flash-latest"];
        return new Response(JSON.stringify({ data: ids.map((id) => ({ id })) }), { status: 200 });
      }
      const model = String((JSON.parse(String(init?.body ?? "{}")) as { model?: string }).model);
      calls.push(`${url.host} ${model}`);
      if (url.host !== "integrate.api.nvidia.com") return new Response(JSON.stringify([{ error: { code: 429, message: "You exceeded your current quota. limit: 20" } }]), { status: 429 });
      // NVIDIA's strong models are retired, so its small one, which answers, ranks behind Gemini's flash models.
      return model === "meta/llama-3.1-8b-instruct" ? answer(`von ${model}`) : new Response('{"status":410,"title":"Gone"}', { status: 410 });
    }));
    const { call, env } = setup({ AI: { run: async () => { throw new Error("Workers AI ist gerade nicht erreichbar"); } } } as Partial<Env>);
    await call("/api/providers/gemini/key", { method: "PUT", body: { apiKey: "AIza-test-key-0000" }, scopes: "providers:write" });
    await call("/api/providers/nvidia/key", { method: "PUT", body: { apiKey: NVIDIA_KEY }, scopes: "providers:write" });
    await call("/api/models/routing", { method: "PUT", body: { mode: "free", maxAttempts: 12 }, scopes: "providers:write" });
    // Each draw orders the models differently; the first step is the one that counts, later ones see Gemini waiting.
    for (const random of [0.01, 0.5, 0.99]) {
      calls.length = 0;
      const result = await (await ModelRouter.load(env, "owner", { random: () => random })).chat("coder", { messages: [{ role: "user", content: "x" }] });
      expect(result.target.provider).toBe("nvidia");
      expect(calls.filter((entry) => entry.startsWith("generativelanguage")).length).toBeLessThanOrEqual(2);
    }
  });

  it("calls the models busy, with the time until the first is free, when every one only hit a limit or a timeout (07.12.2026)", async () => {
    stubProviders(() => new Response('{"error":"rate"}', { status: 429, headers: { "retry-after": "600" } }));
    const { call, env } = setup({ AI: { run: async () => { throw new Error("Workers AI ist gerade nicht erreichbar"); } } } as Partial<Env>);
    for (const [id, apiKey] of [["nvidia", NVIDIA_KEY], ["openrouter", OPENROUTER_KEY]] as const) await call(`/api/providers/${id}/key`, { method: "PUT", body: { apiKey }, scopes: "providers:write" });
    await call("/api/models/routing", { method: "PUT", body: { mode: "free" }, scopes: "providers:write" });
    const failed = await (await ModelRouter.load(env, "owner", { random: () => 0.5 })).chat("coder", { messages: [{ role: "user", content: "x" }] }).catch((error: Error) => error);
    expect(failed).toBeInstanceOf(ModelError);
    expect((failed as Error).message).toContain(MODELS_BUSY);
    // The limits ask for 600 s, Workers AI's outage clears sooner: the step waits for the first free model, at least 5 min.
    expect(busyWaitMs((failed as Error).message)).toBe(5 * 60_000);
  });

  it("says the models failed, not that they are busy, when one refused the request itself", async () => {
    stubProviders((model, host) => (host === "integrate.api.nvidia.com" ? new Response('{"error":"rate"}', { status: 429 }) : new Response('{"error":{"message":"invalid request"}}', { status: 400 })));
    const { call, env } = setup({ AI: { run: async () => { throw new Error("Workers AI ist gerade nicht erreichbar"); } } } as Partial<Env>);
    for (const [id, apiKey] of [["nvidia", NVIDIA_KEY], ["openrouter", OPENROUTER_KEY]] as const) await call(`/api/providers/${id}/key`, { method: "PUT", body: { apiKey }, scopes: "providers:write" });
    await call("/api/models/routing", { method: "PUT", body: { mode: "free" }, scopes: "providers:write" });
    const failed = await (await ModelRouter.load(env, "owner", { random: () => 0.5 })).chat("coder", { messages: [{ role: "user", content: "x" }] }).catch((error: Error) => error);
    expect((failed as Error).message).not.toContain(MODELS_BUSY);
    expect(busyWaitMs((failed as Error).message)).toBeNull();
  });

  it("leaves the paid models of an account without credit out and asks the others, instead of blaming the request (07.12.2026)", async () => {
    // DeepSeek and OpenRouter both said 402; read as two refusals of the request, the step ended after three attempts.
    const empty = (host: string) => new Response(JSON.stringify({ error: { message: host === "api.deepseek.com" ? "Insufficient Balance" : "This request would exceed your available credits", code: 402 } }), { status: 402 });
    const calls = stubProviders((model, host) => (host === "api.deepseek.com" || (host === "openrouter.ai" && !model.endsWith(":free")) ? empty(host) : host === "openrouter.ai" ? answer(`von ${model}`) : new Response('{"title":"Gone"}', { status: 410 })));
    const { call, env } = setup({ AI: { run: async () => { throw new Error("Workers AI ist gerade nicht erreichbar"); } } } as Partial<Env>);
    for (const [id, apiKey] of [["deepseek", "sk-deepseek-test-0000"], ["openrouter", OPENROUTER_KEY], ["nvidia", NVIDIA_KEY]] as const) await call(`/api/providers/${id}/key`, { method: "PUT", body: { apiKey }, scopes: "providers:write" });
    await call("/api/models/routing", { method: "PUT", body: { mode: "auto", maxAttempts: 12 }, scopes: "providers:write" });
    expect(classifyError(new ModelError('deepseek 402: {"error":{"message":"Insufficient Balance"}}', "deepseek", 402))).toMatchObject({ kind: "billing", scope: "paid" });
    // Gemini's ordinary limit names billing as well; it stays a limit.
    expect(classifyError(new ModelError("gemini 429: You exceeded your current quota, please check your plan and billing details", "gemini", 429)).kind).toBe("rate_limit");

    for (const random of [0.01, 0.5, 0.99]) {
      calls.length = 0;
      const result = await (await ModelRouter.load(env, "owner", { random: () => random })).chat("coder", { messages: [{ role: "user", content: "x" }] });
      expect(result.target.model.endsWith(":free")).toBe(true);
      expect(calls.filter((entry) => entry.host === "openrouter.ai" && !entry.model.endsWith(":free")).length).toBeLessThanOrEqual(1);
      expect(calls.filter((entry) => entry.host === "api.deepseek.com").length).toBeLessThanOrEqual(1);
    }
    // The next steps know it: the empty accounts' paid models wait, the free ones do not.
    const health = (await call("/api/models/health")).body as { health: { provider: string; model: string; cooldownUntil: number | null }[] };
    expect(health.health.find((entry) => entry.provider === "deepseek" && entry.model === ":paid")?.cooldownUntil).toBeGreaterThan(Date.now() + 60_000);
  });

  it("fails with the empty accounts named when no model with credit is left, without calling the models busy", async () => {
    stubProviders((_model, host) => (host === "api.deepseek.com" ? new Response('{"error":{"message":"Insufficient Balance"}}', { status: 402 }) : new Response('{"title":"Gone"}', { status: 410 })));
    const { call, env } = setup({ AI: { run: async () => { throw new ModelError("Workers AI 402: insufficient credits", "workers-ai", 402); } } } as Partial<Env>);
    await call("/api/providers/deepseek/key", { method: "PUT", body: { apiKey: "sk-deepseek-test-0000" }, scopes: "providers:write" });
    await call("/api/models/routing", { method: "PUT", body: { mode: "auto" }, scopes: "providers:write" });
    const failed = await (await ModelRouter.load(env, "owner", { random: () => 0.5 })).chat("coder", { messages: [{ role: "user", content: "x" }] }).catch((error: Error) => error);
    expect(failed).toBeInstanceOf(ModelError);
    expect((failed as Error).message).toContain("Insufficient Balance");
    expect((failed as Error).message).not.toContain(MODELS_BUSY);
  });

  it("a key marked as free tier makes a paid provider's models free for this tenant", async () => {
    stubProviders(() => answer("x"));
    const { call } = setup();
    await call("/api/providers/groq/key", { method: "PUT", body: { apiKey: "gsk-test-key-0000", freeTier: true }, scopes: "providers:write" });
    const catalog = (await call("/api/models")).body as { providers: { id: string; free: string; paid: boolean }[] };
    expect(catalog.providers.find((provider) => provider.id === "groq")).toMatchObject({ free: "all", paid: false });
    expect((await call("/api/providers/groq/free-tier", { method: "PUT", body: { freeTier: false }, scopes: "providers:write" })).status).toBe(200);
    const after = (await call("/api/models")).body as { providers: { id: string; free: string }[] };
    expect(after.providers.find((provider) => provider.id === "groq")?.free).toBe("none");
  });
});

describe("what a provider's list says about its models", () => {
  it("reads window, tools and price where the list states them, and nothing where it does not", () => {
    expect(factsOf({ id: "a", context_length: 131072, supported_parameters: ["temperature", "tools"], pricing: { prompt: "0.0000003", completion: "0.0000012" } })).toEqual({ context: 131072, tools: true, inputUsdPerM: 0.3, outputUsdPerM: 1.2 });
    expect(factsOf({ id: "b", supported_parameters: ["temperature"] })).toEqual({ tools: false });
    expect(factsOf({ id: "c", pricing: { prompt: "-1", completion: "0.1" } })).toBeNull();
    expect(factsOf({ id: "d" })).toBeNull();
  });

  it("keeps a free model without tools out of a step with tools from the start, and books a listed price", async () => {
    const listed = [
      { id: "qwen/qwen3-235b-a22b:free", context_length: 8000, supported_parameters: ["temperature"], pricing: { prompt: "0", completion: "0" } },
      { id: "meta/llama-3.3-70b-instruct:free", context_length: 200000, supported_parameters: ["tools"], pricing: { prompt: "0", completion: "0" } },
      { id: "paid/coder", context_length: 200000, supported_parameters: ["tools"], pricing: { prompt: "0.000001", completion: "0.000004" } },
    ];
    const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (new URL(String(input instanceof Request ? input.url : input)).pathname.endsWith("/models")) return new Response(JSON.stringify({ data: listed }), { status: 200, headers: { "content-type": "application/json" } });
      const model = String((JSON.parse(String(init?.body ?? "{}")) as { model?: string }).model);
      asked.push(model);
      return model === "meta/llama-3.3-70b-instruct:free" ? new Response('{"error":"rate"}', { status: 429 }) : answer("ok");
    }));
    const { call, env } = setup({ AI: { run: async () => { throw new ModelError("überlastet", "workers-ai", 503); } } } as Partial<Env>);
    await call("/api/providers/openrouter/key", { method: "PUT", body: { apiKey: OPENROUTER_KEY }, scopes: "providers:write" });
    await call("/api/models/routing", { method: "PUT", body: { mode: "free", paidFallback: true }, scopes: "providers:write" });
    const router = await ModelRouter.load(env, "owner", { random: () => 0.5 });

    const tools = [{ name: "probe", description: "", parameters: {} }];
    await router.chat("worker-cheap", { messages: [{ role: "user", content: "x" }], tools });
    // The free model with tools is busy: the paid one answers, and the stronger free model without tools is never asked.
    expect(asked).toEqual(["meta/llama-3.3-70b-instruct:free", "paid/coder"]);

    const paid = await router.chat("worker-cheap", { messages: [{ role: "user", content: "x" }] }, { pinned: { provider: "openrouter", model: "paid/coder" } });
    expect(paid.target.model).toBe("paid/coder");
    // 10 tokens in and 3 out at 1 $ and 4 $ per million, not the safety estimate for an unlisted model.
    expect(paid.costUsd).toBeCloseTo((10 * 1 + 3 * 4) / 1_000_000, 9);
  });
});

describe("the platform grows with its providers", () => {
  it("reloads a key's model list once a day in the maintenance round", async () => {
    stubProviders(() => answer("x"));
    const { call, env } = setup();
    await call("/api/providers/nvidia/key", { method: "PUT", body: { apiKey: NVIDIA_KEY }, scopes: "providers:write" });
    await env.DB.prepare("UPDATE provider_credentials SET verified_at = unixepoch() - 90000, models = '[]' WHERE provider_id = 'nvidia'").run();
    expect(await runMaintenance(env)).toMatchObject({ modelListsRefreshed: 1 });
    const row = (await env.DB.prepare("SELECT models FROM provider_credentials WHERE provider_id = 'nvidia'").first()) as { models: string };
    expect(JSON.parse(row.models)).toContain("moonshotai/kimi-k2-instruct");
  });
});
