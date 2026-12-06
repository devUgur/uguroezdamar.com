import { afterEach, describe, expect, it, vi } from "vitest";
import { pauseCoder } from "../apps/api/src/nodes/coder-pause.ts";
import { recordCoderUsage } from "../apps/api/src/nodes/coder-usage.ts";
import { coderOutKey } from "../apps/api/src/nodes/port.ts";
import { advanceSession, listPrice, nextCeiling, quotaUnits, SESSION_MS, WEEK_MS, weekStart } from "../apps/api/src/usage/coder-quota.ts";
import { parseLimitNotice } from "../apps/api/src/usage/limit-notice.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * ADR 0059, Z1: the platform sees a plan's quota. It counts what its runs used per account in the five-hour window and
 * the week, learns the ceiling when the plan says "limit", and rests the account until the time the CLI named, on every
 * machine signed in under that account.
 */
afterEach(() => vi.useRealTimers());

// 02.12.2026, 11:00 in Berlin.
const NOW = Date.parse("2026-12-02T10:00:00Z");
const MIN = 60_000;

describe("reading what a CLI says at its limit", () => {
  it("takes the epoch of older Claude Code", () => {
    const reset = NOW + 4 * 3_600_000;
    expect(parseLimitNotice(`Claude AI usage limit reached|${reset / 1000}`, NOW)).toEqual({ window: null, resetsAt: reset });
  });

  it("reads a clock time in the named zone, today or tomorrow", () => {
    expect(parseLimitNotice("5-hour limit reached ∙ resets 3pm (Europe/Berlin)", NOW)).toEqual({ window: "session", resetsAt: Date.parse("2026-12-02T14:00:00Z") });
    expect(parseLimitNotice("Limit reached · resets 9:30am (Europe/Berlin)", NOW).resetsAt).toBe(Date.parse("2026-12-03T08:30:00Z"));
    expect(parseLimitNotice("usage limit reached, resets 4pm", NOW).resetsAt).toBe(Date.parse("2026-12-02T16:00:00Z"));
  });

  it("reads a date and a weekday for the week, across daylight saving time", () => {
    expect(parseLimitNotice("Weekly limit reached ∙ resets Dec 7 at 10am (Europe/Berlin)", NOW)).toEqual({ window: "week", resetsAt: Date.parse("2026-12-07T09:00:00Z") });
    expect(parseLimitNotice("Weekly limit reached ∙ resets Mon 9am (Europe/Berlin)", NOW).resetsAt).toBe(Date.parse("2026-12-07T08:00:00Z"));
    // Summer time, five days ahead.
    const june = Date.parse("2027-06-28T10:00:00Z");
    expect(parseLimitNotice("Weekly limit reached ∙ resets Jul 1 at 10am (Europe/Berlin)", june).resetsAt).toBe(Date.parse("2027-07-01T08:00:00Z"));
  });

  it("reads Codex's relative time", () => {
    expect(parseLimitNotice("You've hit your usage limit. Try again in 2 hours 13 minutes.", NOW).resetsAt).toBe(NOW + 133 * MIN);
    expect(parseLimitNotice("You've hit your usage limit. Try again in 45 minutes.", NOW).resetsAt).toBe(NOW + 45 * MIN);
  });

  it("names nothing it cannot read", () => {
    expect(parseLimitNotice("usage limit", NOW)).toEqual({ window: null, resetsAt: null });
    expect(parseLimitNotice("limit reached ∙ resets 3pm (Mars/Base)", NOW).resetsAt).toBeNull();
    // A time in the past or far out is a misreading.
    expect(parseLimitNotice("Claude AI usage limit reached|1700000000", NOW).resetsAt).toBeNull();
  });
});

describe("windows and ceilings", () => {
  it("weighs models by their list price", () => {
    const usage = { inputTokens: 100_000, outputTokens: 10_000 };
    expect(quotaUnits("claude-opus-5-5", usage)).toBeGreaterThan(quotaUnits("claude-sonnet-5-5", usage));
    expect(quotaUnits("claude-sonnet-5-5", usage)).toBeGreaterThan(quotaUnits("claude-haiku-5-5", usage));
    // Cached input costs little.
    expect(quotaUnits("claude-sonnet-5-5", { ...usage, cacheReadTokens: 90_000 })).toBeLessThan(quotaUnits("claude-sonnet-5-5", usage) / 2);
    // A dated name finds its family.
    expect(listPrice("claude-opus-5-5-20261101")).toMatchObject({ inputUsdPerM: 4 });
  });

  it("starts a session with the first run after the last one closed", () => {
    const open = advanceSession({ session_start: null, session_units: 0, session_resets_at: null }, 2, NOW);
    expect(open).toEqual({ session_start: NOW, session_units: 2, session_resets_at: null });
    expect(advanceSession(open, 3, NOW + SESSION_MS - 1).session_units).toBe(5);
    expect(advanceSession(open, 3, NOW + SESSION_MS)).toEqual({ session_start: NOW + SESSION_MS, session_units: 3, session_resets_at: null });
  });

  it("carries a known weekly reset forward and learns the ceiling from hits", () => {
    const reset = NOW - 2 * 86_400_000;
    expect(weekStart(reset, NOW)).toEqual({ since: reset, resetsAt: reset + WEEK_MS });
    expect(weekStart(NOW + 3 * 86_400_000, NOW)).toEqual({ since: NOW + 3 * 86_400_000 - WEEK_MS, resetsAt: NOW + 3 * 86_400_000 });
    expect(weekStart(null, NOW)).toEqual({ since: NOW - WEEK_MS, resetsAt: null });
    expect(nextCeiling(null, 10)).toBe(10);
    expect(nextCeiling(10, 20)).toBeCloseTo(13);
    expect(nextCeiling(10, 0)).toBe(10);
  });
});

const DESKTOP = "d6fd9abe-5902-40bc-a333-d2176ffbb709";
const LAPTOP = "a1b2c3d4-5902-40bc-a333-d2176ffbb709";
const OTHER = "c3d4e5f6-5902-40bc-a333-d2176ffbb709";

async function machines() {
  const ttl = new Map<string, number | undefined>();
  const h = apiHarness();
  const put = h.env.CONFIG.put.bind(h.env.CONFIG);
  h.env.CONFIG.put = (async (key: string, value: string, options?: { expirationTtl?: number }) => {
    ttl.set(key, options?.expirationTtl);
    return put(key, value);
  }) as typeof h.env.CONFIG.put;
  const node = async (id: string, name: string, account: { label: string; mode: string }) => {
    await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES (?, 'owner', ?, ?, unixepoch() + 600, 'test')").bind(`e-${id}`, name, `h-${id}`).run();
    await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json) VALUES (?, 'owner', ?, ?, 'k', 'online', ?)")
      .bind(id, `e-${id}`, name, JSON.stringify({ coders: ["claude"], accounts: [{ coder: "claude", ...account }] }))
      .run();
  };
  await node(DESKTOP, "Desktop", { label: "Max", mode: "subscription" });
  await node(LAPTOP, "Laptop", { label: "Max", mode: "subscription" });
  await node(OTHER, "Zweitkonto", { label: "Pro", mode: "subscription" });
  return { h, ttl };
}

const turn = (tokensIn: number, tokensOut: number) => ({ kind: "usage" as const, step: 1, model: "claude-sonnet-5-5", tokensIn, tokensOut, cacheReadTokens: 0 });

describe("an account at its limit", () => {
  it("counts plan turns, learns the ceiling and rests every machine of the account until the reset", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW - 2 * 3_600_000 });
    const { h, ttl } = await machines();
    const run = { tenantId: "owner", runId: "run-1" };
    await recordCoderUsage(h.env, run, { coder: "claude", account: { label: "Max", mode: "subscription" } }, turn(1_000_000, 100_000));
    vi.setSystemTime(NOW);
    await recordCoderUsage(h.env, run, { coder: "claude", account: { label: "Max", mode: "subscription" } }, turn(500_000, 50_000));
    // An API key is billed in money, not in a plan's window.
    await recordCoderUsage(h.env, run, { coder: "claude", account: { label: "Schlüssel", mode: "api" } }, turn(500_000, 50_000));

    const pause = await pauseCoder(h.env, "owner", DESKTOP, "claude", "limit", "5-hour limit reached ∙ resets 3pm (Europe/Berlin)", NOW);
    expect(pause).toEqual({ until: Date.parse("2026-12-02T14:00:00Z"), known: true, window: "session" });
    expect(h.kv.get(coderOutKey(DESKTOP, "claude"))).toBe("limit");
    expect(h.kv.get(coderOutKey(LAPTOP, "claude"))).toBe("limit");
    expect(h.kv.has(coderOutKey(OTHER, "claude"))).toBe(false);
    expect(ttl.get(coderOutKey(LAPTOP, "claude"))).toBe(4 * 3600);

    const { body } = await h.request("/api/usage/quota");
    const accounts = (body as { accounts: Record<string, any>[] }).accounts;
    expect(accounts).toHaveLength(1);
    const [max] = accounts;
    // Sonnet: 1.5M in at $2, 150k out at $10.
    expect(max!.session.units).toBeCloseTo(4.5);
    expect(max!.session.ceiling).toBeCloseTo(4.5);
    expect(max!.session.usedPercent).toBe(100);
    expect(max!.session).toMatchObject({ resetsAt: Date.parse("2026-12-02T14:00:00Z"), resetKnown: true, startedAt: Date.parse("2026-12-02T09:00:00Z") });
    expect(max!.week).toMatchObject({ resetKnown: false, ceiling: null });
    expect(max!.week.units).toBeCloseTo(4.5);
    expect(max).toMatchObject({ coder: "claude", account: "Max", hits: 1, lastHitWindow: "session", pausedUntil: Date.parse("2026-12-02T14:00:00Z") });

    // After the reset the next turn opens a new window and the pause is over.
    vi.setSystemTime(Date.parse("2026-12-02T14:05:00Z"));
    await recordCoderUsage(h.env, run, { coder: "claude", account: { label: "Max", mode: "subscription" } }, turn(100_000, 10_000));
    const after = ((await h.request("/api/usage/quota")).body as { accounts: Record<string, any>[] }).accounts[0]!;
    expect(after.session.units).toBeCloseTo(0.3);
    expect(after.session.usedPercent).toBe(7);
    expect(after.session.startedAt).toBe(Date.parse("2026-12-02T14:05:00Z"));
    expect(after.pausedUntil).toBeNull();
    expect(after.week.units).toBeCloseTo(4.8);
  });

  it("guesses a short pause when the CLI names no time, and learns the week's reset when it does", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW - 30 * MIN });
    const { h, ttl } = await machines();
    await recordCoderUsage(h.env, { tenantId: "owner", runId: "run-1" }, { coder: "claude", account: { label: "Max", mode: "subscription" } }, turn(100_000, 10_000));
    vi.setSystemTime(NOW);
    // The window opened half an hour ago: the guess is capped at 90 minutes, not the 4.5 hours left of the estimate.
    expect(await pauseCoder(h.env, "owner", DESKTOP, "claude", "limit", "usage limit", NOW)).toEqual({ until: NOW + 90 * MIN, known: false, window: "session" });
    expect(ttl.get(coderOutKey(DESKTOP, "claude"))).toBe(90 * 60);

    const week = await pauseCoder(h.env, "owner", DESKTOP, "claude", "limit", "Weekly limit reached ∙ resets Mon 9am (Europe/Berlin)", NOW);
    expect(week).toEqual({ until: Date.parse("2026-12-07T08:00:00Z"), known: true, window: "week" });
    const [max] = ((await h.request("/api/usage/quota")).body as { accounts: Record<string, any>[] }).accounts;
    expect(max!.week).toMatchObject({ resetsAt: Date.parse("2026-12-07T08:00:00Z"), resetKnown: true });
    expect(max!.week.ceiling).toBeCloseTo(0.3);
    expect(max!.hits).toBe(2);
  });

  it("rests only the machine for a dead sign-in or an API key's rate limit", async () => {
    const { h, ttl } = await machines();
    await h.db.prepare("UPDATE execution_nodes SET capabilities_json = ? WHERE id = ?").bind(JSON.stringify({ coders: ["claude"], accounts: [{ coder: "claude", label: "Schlüssel", mode: "api" }] }), OTHER).run();
    expect((await pauseCoder(h.env, "owner", DESKTOP, "claude", "auth", "not logged in", NOW)).known).toBe(false);
    expect(h.kv.has(coderOutKey(LAPTOP, "claude"))).toBe(false);
    await pauseCoder(h.env, "owner", OTHER, "claude", "limit", "rate limit, 429", NOW);
    expect(ttl.get(coderOutKey(OTHER, "claude"))).toBe(30 * 60);
    expect(((await h.request("/api/usage/quota")).body as { accounts: unknown[] }).accounts).toEqual([]);
  });
});
