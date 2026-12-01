import { describe, expect, it } from "vitest";
import { priceText } from "../apps/office/src/features/models/ui/ModelList.tsx";
import { accountsAttention, infraAttention, limitsAttention } from "../apps/office/src/features/usage/attention.ts";
import { periodOf, startOf, withPeriod } from "../apps/office/src/features/usage/period.ts";
import { colorsOf, seriesOf } from "../apps/office/src/features/usage/series.ts";
import type { UsageGroup, WorkLimits } from "../apps/office/src/features/usage/types.ts";
import { amount, percent, usd } from "../apps/office/src/lib/format.ts";
import { readable, type InfraUsage } from "../apps/office/src/ui/quota/types.ts";

/** Verbrauch & Limits in the office (ADR 0053). */
const NOW = Date.parse("2026-12-01T12:00:00Z");

const group = (key: string, costPerDay: number[]): UsageGroup => ({
  key, label: key, costPerDay, costUsd: costPerDay.reduce((sum, value) => sum + value, 0), uncachedUsd: 0, tokensIn: 0, tokensOut: 0, cacheReadTokens: 0, calls: 1, errors: 0, avgLatencyMs: null, parts: [],
});

const limits = (over: Partial<WorkLimits["today"]> = {}): WorkLimits => ({
  defaults: { tenant: { dailyUsd: 10, ticketUsd: 2, maxParallel: 3 }, project: { dailyUsd: null, ticketUsd: null, maxParallel: 1 } },
  tenant: { dailyUsd: null, ticketUsd: null, maxParallel: null, version: 0 },
  projects: [],
  today: { spentUsd: 1, runningTickets: 0, byProject: {}, ...over },
  agents: [
    { agentId: "developer", agent: "Entwickler", budgetUsd: 2, source: "own", spentUsd: 1.9, ratio: 0.95, warning: true },
    { agentId: "chef", agent: "Chef-Agent", budgetUsd: 5, source: "own", spentUsd: 0, ratio: 0, warning: false },
  ],
  runtime: [],
});

const infra = (over: Partial<InfraUsage> = {}): InfraUsage => ({
  available: true, plan: { plan: "paid", label: "Workers Paid", usdPerMonth: 5, syncedAt: NOW }, period: null, days: [], queries: [], costUsd: 5,
  quotas: [{ key: "kv.writes", service: "KV", label: "Schreibungen", unit: "count", source: "", window: "month", limit: 100, used: 80, today: 1, share: 0.8, warn: true, projected: null, overUsd: 0, over: null, perDay: [], parts: [] }],
  ...over,
});

describe("what needs a look", () => {
  it("names used-up budgets, quotas and empty accounts, and nothing when all is fine", () => {
    expect(limitsAttention(limits()).map((item) => item.key)).toEqual(["agent:developer"]);
    expect(limitsAttention(limits({ spentUsd: 8.5 }))[0]?.text).toContain("85 %");
    expect(infraAttention(infra(), NOW).map((item) => item.key)).toEqual(["quota:kv.writes"]);
    expect(accountsAttention([{ providerId: "deepseek", account: { usable: false, currency: "USD", balance: 0, spent: null, limit: null }, error: null }])[0]?.tone).toBe("warn");
    expect([...limitsAttention(null), ...infraAttention(null, NOW), ...infraAttention(infra({ quotas: [] }), NOW), ...accountsAttention([])]).toEqual([]);
  });

  it("says when the plan is only assumed or was read long ago", () => {
    const plan = { plan: "free" as const, label: "", usdPerMonth: 0, syncedAt: null };
    expect(infraAttention(infra({ quotas: [], plan }), NOW)[0]).toMatchObject({ key: "plan", tone: "warn" });
    expect(infraAttention(infra({ quotas: [], plan: { ...plan, syncedAt: NOW - 20 * 86_400_000 } }), NOW)[0]?.tone).toBe("info");
  });

  it("treats an answer of an older API as not available", () => {
    expect(readable({ available: true, measures: [] } as unknown as InfraUsage)).toBeNull();
    expect(readable(infra())).not.toBeNull();
  });
});

describe("the chart", () => {
  it("gives the first five a color of their own, and from six on draws the rest together", () => {
    const five = ["a", "b", "c", "d", "e"].map((key, index) => group(key, [5 - index]));
    expect([...colorsOf(five).values()]).toEqual(["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"]);
    const many = [...five, group("f", [0.5]), group("g", [0])];
    const series = seriesOf(many, ["2026-12-01"]);
    expect(series.map((entry) => entry.label)).toEqual(["a", "b", "c", "d", "2 weitere"]);
    expect(series.at(-1)).toMatchObject({ color: "chart-rest", values: [1.5] });
    // What cost nothing is in the list, not in the chart.
    expect(colorsOf(many).get("g")).toBe("chart-rest");
  });
});

describe("the period", () => {
  it("recognises its presets and keeps the filters", () => {
    expect(startOf(1, NOW)).toBe("2026-12-01");
    expect(periodOf({}, NOW)).toBe(30);
    expect(periodOf({ from: startOf(7, NOW) }, NOW)).toBe(7);
    expect(periodOf({ from: "2026-01-01" }, NOW)).toBeNull();
    expect(withPeriod({ agent: "chef", to: "2026-11-01" }, 7, NOW)).toBe("agent=chef&from=2026-11-25");
  });
});

describe("numbers", () => {
  it("stay readable from very small to very large", () => {
    expect(usd(0.00001)).toBe("< 0,0001 $");
    expect(usd(0.0021)).toBe("0,0021 $");
    expect(usd(1.5)).toBe("1,50 $");
    expect(amount(25e9, "count")).toBe("25 Mrd.");
    expect(amount(6_901_760, "bytes")).toBe("6,9 MB");
    expect(percent(1, 1_000)).toBe("< 1 %");
    expect(percent(1, 0)).toBe("–");
  });

  it("show a model's price with cache and off-peak hours", () => {
    expect(priceText({ id: "x", label: "x", inputUsdPerM: 1.32, outputUsdPerM: 3.96, cacheReadUsdPerM: 0.044, offPeakFactor: 0.5 })).toBe("1,32 / 3,96 $, Cache 0,044, Nebenzeit 50 %");
    expect(priceText({ id: "x", label: "x", inputUsdPerM: null, outputUsdPerM: null })).toBe("Preis unbekannt");
  });
});
