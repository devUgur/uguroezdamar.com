import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cloudflareUsage } from "../apps/api/src/cloudflare/usage.ts";
import { readAccount } from "../apps/api/src/models/accounts.ts";
import { infraUsage } from "../apps/api/src/usage/infra.ts";
import { ASSUMED_PLAN, billingPeriod, parsePlan, PLAN_KEY, quotaStates, type HostPlan } from "../apps/api/src/usage/quotas.ts";
import type { Env } from "../apps/api/src/env.ts";
import { configNamespace, planFrom } from "../tooling/cli/src/lib/cloudflare-account.ts";

/** The usage view (docs/operations/cloudflare-usage.md): numbers from the host, the plan from the CLI, limits from the catalog. */
const NOW = Date.parse("2026-12-01T06:00:00Z");
const DAY = "2026-12-01";
const PAID: HostPlan = { plan: "paid", label: "Workers Paid", usdPerMonth: 5, periodStart: "2026-11-03", since: "2026-11-30", syncedAt: NOW, databases: { "db-1": "agents-dev" } };

const sums = {
  workers: [{ sum: { requests: 1200, cpuTimeUs: 5_000_000 }, dimensions: { date: DAY, scriptName: "api-dev" } }],
  objects: [
    { sum: { requests: 80_000 }, dimensions: { date: DAY } },
    { sum: { requests: 90_000 }, dimensions: { date: "2026-11-27" } },
  ],
  d1: [{ sum: { rowsRead: 40_000, rowsWritten: 900 }, dimensions: { date: DAY, databaseId: "db-1" } }],
  kv: [
    { sum: { requests: 300 }, dimensions: { date: DAY, actionType: "read" } },
    { sum: { requests: 20 }, dimensions: { date: DAY, actionType: "write" } },
    { sum: { requests: 5 }, dimensions: { date: DAY, actionType: "delete" } },
  ],
  ai: [
    { sum: { totalNeurons: 12_000 }, dimensions: { date: "2026-11-26", modelId: "llama" } },
    { sum: { totalNeurons: 11_000 }, dimensions: { date: "2026-11-30", modelId: "llama" } },
  ],
  r2: [
    { sum: { requests: 7 }, dimensions: { date: DAY, actionType: "GetObject" } },
    { sum: { requests: 2 }, dimensions: { date: DAY, actionType: "PutObject" } },
    { sum: { requests: 9 }, dimensions: { date: DAY, actionType: "DeleteObject" } },
  ],
};
const stored = {
  d1Storage: [
    { max: { databaseSizeBytes: 700 }, dimensions: { date: DAY, databaseId: "db-1" } },
    { max: { databaseSizeBytes: 600 }, dimensions: { date: "2026-11-30", databaseId: "db-1" } },
    { max: { databaseSizeBytes: 50 }, dimensions: { date: DAY, databaseId: "db-2" } },
  ],
  queries: [{ count: 2, sum: { rowsRead: 18_000, rowsWritten: 0 }, dimensions: { query: "SELECT\n  1" } }],
};

function cloudflare(failFirst = false) {
  const bodies: { query: string; variables: Record<string, string> }[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer token");
    const body = JSON.parse(String(init.body)) as { query: string; variables: Record<string, string> };
    bodies.push(body);
    if (failFirst && bodies.length <= 2) return Response.json({ data: null, errors: [{ message: "denied" }] });
    return Response.json({ data: { viewer: { accounts: [body.query.includes("query Sums") ? sums : stored] } } });
  }) as typeof fetch;
  return { bodies, port: cloudflareUsage("token", "account", fetcher) };
}

function env(port: unknown, plan: unknown): Env {
  return { INFRA_USAGE: port, CONFIG: { get: async (key: string) => (key === PLAN_KEY ? plan : null) } } as unknown as Env;
}

beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

describe("infrastructure usage", () => {
  it("reads the period once and keeps the answer five minutes", async () => {
    const { bodies, port } = cloudflare();
    await port.read("2026-11-03", {});
    await port.read("2026-11-03", {});
    expect(bodies).toHaveLength(2);
    expect(bodies[0]?.variables).toMatchObject({ account: "account", from: "2026-11-03" });
    await port.read("2026-12-03", {});
    expect(bodies).toHaveLength(4);
  });

  it("does not keep a failed answer", async () => {
    const { port } = cloudflare(true);
    await expect(port.read("2026-11-03", {})).rejects.toThrow("denied");
    await expect(port.read("2026-11-03", {})).resolves.toMatchObject({ days: expect.any(Array) });
  });

  it("compares the month with what the paid plan includes", async () => {
    const view = await infraUsage(env(cloudflare().port, PAID), "owner");
    const quota = (key: string) => view.quotas.find((entry) => entry.key === key);
    expect(view).toMatchObject({ available: true, plan: { plan: "paid", label: "Workers Paid" }, period: { from: "2026-11-03", to: "2026-12-02" } });
    expect(quota("do.requests")).toMatchObject({ window: "month", limit: 1_000_000, used: 170_000, today: 80_000, warn: false, overUsd: 0 });
    expect(quota("d1.rowsRead")).toMatchObject({ limit: 25_000_000_000, parts: [{ label: "agents-dev", used: 40_000 }] });
    expect(quota("d1.storage")).toMatchObject({ window: "total", used: 750 });
    expect(quota("r2.classB")?.used).toBe(7);
    expect(quota("r2.classA")?.used).toBe(2);
    expect(quota("kv.deletes")?.used).toBe(5);
    // Daily neurons above the free amount cost money only since the plan began: 1,000 on 30.11., nothing for 26.11.
    expect(quota("ai.neurons")).toMatchObject({ window: "day", used: 0 });
    expect(quota("ai.neurons")?.overUsd).toBeCloseTo(0.011, 9);
    expect(view.costUsd).toBeCloseTo(5.011, 9);
    expect(view.queries).toEqual([{ sql: "SELECT 1", count: 2, rowsRead: 18_000, rowsWritten: 0 }]);
  });

  it("assumes the free plan until the CLI has read the account, and warns from 70 percent", async () => {
    const view = await infraUsage(env(cloudflare().port, null), "owner");
    expect(view.plan).toMatchObject({ plan: "free", syncedAt: null });
    expect(view.quotas.find((entry) => entry.key === "do.requests")).toMatchObject({ window: "day", limit: 100_000, used: 80_000, share: 0.8, warn: true });
    // The free plan has no amount of CPU time per day.
    expect(view.quotas.some((entry) => entry.key === "workers.cpuMs")).toBe(false);
  });

  it("is for the owner only, and says what is missing", async () => {
    expect(await infraUsage(env(cloudflare().port, PAID), "acme")).toMatchObject({ available: false, quotas: [] });
    expect(await infraUsage(env(undefined, PAID), "owner")).toMatchObject({ available: false, plan: { plan: "paid" }, reason: expect.stringContaining("CF_ANALYTICS_TOKEN") });
  });
});

describe("the plan", () => {
  it("finds the billing period by its day of the month, also in short months", () => {
    expect(billingPeriod(PAID)).toMatchObject({ from: "2026-11-03", to: "2026-12-02" });
    expect(billingPeriod(PAID, Date.parse("2026-12-03T00:00:00Z"))).toMatchObject({ from: "2026-12-03", to: "2027-01-02" });
    expect(billingPeriod({ ...PAID, periodStart: "2026-10-31" }, Date.parse("2027-02-28T12:00:00Z"))).toMatchObject({ from: "2027-02-28" });
    expect(billingPeriod(ASSUMED_PLAN)).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
  });

  it("ignores a stored value that is no plan", () => {
    for (const value of [null, "paid", {}, { plan: "enterprise" }]) expect(parsePlan(value)).toEqual(ASSUMED_PLAN);
    expect(parsePlan({ plan: "paid", periodStart: "gestern" })).toMatchObject({ plan: "paid", periodStart: null });
  });

  it("is read from the account's subscriptions by the CLI", () => {
    const subscriptions = [
      { rate_plan: { id: "free" }, price: 0 },
      { rate_plan: { id: "workers_paid", public_name: "Workers Paid" }, price: 5, created_date: "2026-11-30T17:23:31Z", current_period_start: "2026-11-03T00:00:00Z" },
    ];
    expect(planFrom(subscriptions, [{ uuid: "db-1", name: "agents-dev" }], NOW)).toEqual(PAID);
    expect(planFrom([], [], NOW)).toMatchObject({ plan: "free", usdPerMonth: 0 });
    expect(configNamespace("dev")).not.toBe(configNamespace("prod"));
  });

  it("projects the month from what is used so far", () => {
    const half = Date.parse("2026-11-18T00:00:00Z");
    const { quotas } = quotaStates(PAID, { days: [{ day: "2026-11-10", values: { "do.requests": 400_000 } }], stored: {}, parts: {}, queries: [] }, half);
    expect(quotas.find((quota) => quota.key === "do.requests")?.projected).toBeCloseTo(800_000, 0);
  });
});

describe("provider accounts", () => {
  it("reads the credit and never repeats the key", async () => {
    const ok = (async () => Response.json({ is_available: true, balance_infos: [{ currency: "CNY", total_balance: "7" }, { currency: "USD", total_balance: "4.21" }] })) as unknown as typeof fetch;
    expect(await readAccount("deepseek", "sk-geheim", ok)).toEqual({ account: { usable: true, currency: "USD", balance: 4.21, spent: null, limit: null }, error: null });
    const failing = (async () => {
      throw new Error("bad sk-geheim");
    }) as unknown as typeof fetch;
    expect(await readAccount("deepseek", "sk-geheim", failing)).toEqual({ account: null, error: "bad …" });
    expect(await readAccount("mistral", "sk-geheim")).toEqual({ account: null, error: null });
  });
});
