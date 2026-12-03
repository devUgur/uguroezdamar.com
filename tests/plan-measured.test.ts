import { afterEach, describe, expect, it, vi } from "vitest";
import { pauseCoder } from "../apps/api/src/nodes/coder-pause.ts";
import { recordCoderLimit, recordCoderUsage } from "../apps/api/src/nodes/coder-usage.ts";
import { coderItems } from "../apps/api/src/nodes/port.ts";
import { CoderStream, planLimit, planLimits, shapeOf } from "../tooling/cli/src/commands/coder-stream.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * ADR 0061, R1: the plan reports its own share with each model turn. The node reads it from the CLI's stream, the
 * platform keeps it per account, prefers it over the estimate while its window is open, and holds planning and
 * background work as soon as the plan warns.
 */
afterEach(() => vi.useRealTimers());

// Wednesday, 02.12.2026, 11:00 in Berlin: inside the default hours.
const NOW = Date.parse("2026-12-02T10:00:00Z");
const HOUR = 3_600_000;
const NODE = "d6fd9abe-5902-40bc-a333-d2176ffbb709";
const MAX = { coder: "claude" as const, account: { label: "Max", mode: "subscription" as const } };

const limit = (more: Partial<{ status: "allowed" | "warning" | "rejected"; window: "session" | "week" | null; usedPercent: number | null; resetsAt: number | null }> = {}) => ({
  kind: "limit" as const,
  step: 1,
  status: "allowed" as const,
  window: "session" as const,
  usedPercent: 40,
  resetsAt: NOW + 2 * HOUR,
  ...more,
});

async function quota(h: ReturnType<typeof apiHarness>) {
  return ((await h.request("/api/usage/quota")).body as { accounts: Record<string, any>[] }).accounts;
}

describe("reading the plan's report from the stream", () => {
  it("takes status, share, window and reset of a rate_limit_event", () => {
    const reset = Math.floor((NOW + 2 * HOUR) / 1000);
    expect(planLimit({ status: "allowed", utilization: 0.42, resetsAt: reset, rateLimitType: "five_hour" })).toEqual({ status: "allowed", window: "session", usedPercent: 42, resetsAt: reset * 1000 });
    expect(planLimit({ status: "allowed_warning", utilization: 0.915, rateLimitType: "seven_day" })).toEqual({ status: "warning", window: "week", usedPercent: 91.5, resetsAt: null });
    // A limit of one model family is no window of the plan.
    expect(planLimit({ status: "rejected", rateLimitType: "seven_day_opus" })).toEqual({ status: "rejected", window: null, usedPercent: null, resetsAt: null });
    expect(planLimit({ status: "unknown" })).toBeNull();
    expect(planLimit(null)).toBeNull();
  });

  it("reads both windows of an event as recorded from `claude -p` on a plan (03.12.2026), the event's own window last", () => {
    const recorded = {
      status: "allowed", resetsAt: 1796316600, rateLimitType: "five_hour", overageStatus: "rejected", isUsingOverage: false,
      unifiedWindows: { five_hour: { utilization: 0.36, resetsAt: 1796316600, status: "allowed" }, seven_day: { utilization: 0.1, resetsAt: 1796886000, status: "allowed" } },
    };
    expect(planLimits(recorded)).toEqual([
      { status: "allowed", window: "week", usedPercent: 10, resetsAt: 1796886000000 },
      { status: "allowed", window: "session", usedPercent: 36, resetsAt: 1796316600000 },
    ]);
    // The week is about to run out: it comes last, with the status the event gave it.
    const week = { ...recorded, status: "allowed_warning", rateLimitType: "seven_day", unifiedWindows: { ...recorded.unifiedWindows, seven_day: { utilization: 0.92, resetsAt: 1796886000, status: "allowed_warning" } } };
    expect(planLimits(week).map((limit) => [limit.window, limit.status, limit.usedPercent])).toEqual([["session", "allowed", 36], ["week", "warning", 92]]);
    // A limit of one model family: both windows, then the report without a window.
    expect(planLimits({ ...recorded, status: "rejected", rateLimitType: "seven_day_opus" }).map((limit) => limit.window)).toEqual(["session", "week", null]);
    // Without unifiedWindows (the first recording): the top level alone.
    expect(planLimits({ status: "allowed", resetsAt: 1796298600, rateLimitType: "five_hour" })).toEqual([{ status: "allowed", window: "session", usedPercent: null, resetsAt: 1796298600000 }]);
    expect(planLimits({ status: "unknown", unifiedWindows: recorded.unifiedWindows })).toEqual([]);
  });

  it("turns the event into a limit item between the turns", () => {
    const stream = new CoderStream();
    const lines = stream.push(`${JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "allowed", utilization: 0.1, rateLimitType: "five_hour" } })}\n`);
    expect(lines).toEqual([{ items: [{ kind: "limit", step: 0, status: "allowed", window: "session", usedPercent: 10, resetsAt: null }] }]);
  });

  it("records shapes without text, addresses or tokens", () => {
    const shape = shapeOf({ type: "system", subtype: "init", model: "claude-haiku-5-5", cwd: "/work/secret-project", account: { email: "someone@example.com", subscriptionType: "max" }, tools: ["Read", "Edit"], apiKeySource: "none", session_id: "abc" });
    expect(shape).toBe('{type=system subtype=init model=claude-haiku-5-5 cwd:"…20" account:{email:"…19" subscriptionType=max} tools:[2] apiKeySource=none session_id:"…3"}');
    expect(shape).not.toContain("example.com");
    // A shown name with a value that is no identifier stays hidden.
    expect(shapeOf({ status: "sk-ant-oat01 with spaces" })).toBe('{status:"…24"}');
  });

  it("checks the item again on the platform's side", () => {
    expect(coderItems([{ kind: "limit", step: 2, status: "warning", window: "month", usedPercent: 140, resetsAt: -5 }])).toEqual([{ kind: "limit", step: 2, status: "warning", window: null, usedPercent: 100, resetsAt: null }]);
    expect(coderItems([{ kind: "limit", step: 2, status: "maybe" }])).toEqual([]);
  });
});

describe("the measured quota of an account", () => {
  it("prefers the plan's share over the estimate and gates by it", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const h = apiHarness();
    await recordCoderUsage(h.env, { tenantId: "owner", runId: "run-1" }, MAX, { kind: "usage", step: 1, model: "claude-sonnet-5-5", tokensIn: 100_000, tokensOut: 10_000, cacheReadTokens: 0 });
    await recordCoderLimit(h.env, "owner", MAX, limit({ usedPercent: 55 }));
    await recordCoderLimit(h.env, "owner", MAX, limit({ window: "week", usedPercent: 20, resetsAt: NOW + 3 * 24 * HOUR }));

    const [max] = await quota(h);
    expect(max!.session).toMatchObject({ usedPercent: 55, measured: true, resetsAt: NOW + 2 * HOUR, resetKnown: true, startedAt: NOW - 3 * HOUR });
    expect(max!.week).toMatchObject({ usedPercent: 20, measured: true, resetsAt: NOW + 3 * 24 * HOUR, resetKnown: true });
    // The estimate in units goes on.
    expect(max!.session.units).toBeCloseTo(0.3);
    expect(max!.limit).toMatchObject({ status: "allowed", usedPercent: 20 });
    // 55 % of the window: tickets and planning go on, background work (up to 50 %) waits.
    expect(Object.fromEntries(max!.gates.map((gate: { klass: string; ok: boolean }) => [gate.klass, gate.ok]))).toEqual({ P0: true, P1: true, P2: true, P3: false });

    // After the reset the measurement no longer describes the open window.
    vi.setSystemTime(NOW + 2 * HOUR + 60_000);
    const [later] = await quota(h);
    expect(later!.session).toMatchObject({ measured: false, usedPercent: null });
  });

  it("holds planning and background work as soon as the plan warns, and reads a report without a window as the session's", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const h = apiHarness();
    await recordCoderLimit(h.env, "owner", MAX, limit({ status: "warning", window: null, usedPercent: 86 }));
    const [max] = await quota(h);
    expect(max!.session.measured).toBe(false);
    const gates = Object.fromEntries(max!.gates.map((gate: { klass: string; ok: boolean; text: string | null }) => [gate.klass, gate]));
    expect(gates.P2).toMatchObject({ ok: false, text: expect.stringContaining("meldet, dass es bald an seine Grenze kommt") });
    expect(gates.P3.ok).toBe(false);
    // 86 % counts for the session: tickets stop at 85 %.
    expect(gates.P1).toMatchObject({ ok: false, text: expect.stringContaining("für Tickets voll (ab 85 %)") });
    expect(gates.P0.ok).toBe(true);
  });

  it("takes the window's reset from a report without a share, and keeps the estimate", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const h = apiHarness();
    await recordCoderUsage(h.env, { tenantId: "owner", runId: "run-1" }, MAX, { kind: "usage", step: 1, model: "claude-sonnet-5-5", tokensIn: 100_000, tokensOut: 10_000, cacheReadTokens: 0 });
    await recordCoderLimit(h.env, "owner", MAX, limit({ usedPercent: null, resetsAt: NOW + 4 * HOUR }));
    const [max] = await quota(h);
    expect(max!.session).toMatchObject({ measured: false, resetsAt: NOW + 4 * HOUR, resetKnown: true, startedAt: NOW - HOUR });
    expect(max!.session.units).toBeCloseTo(0.3);
    expect(max!.limit).toMatchObject({ status: "allowed", usedPercent: null });
  });

  it("keeps nothing for an API key and believes no reset far out", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const h = apiHarness();
    await recordCoderLimit(h.env, "owner", { coder: "claude", account: { label: "Schlüssel", mode: "api" } }, limit());
    expect(await quota(h)).toEqual([]);
    await recordCoderLimit(h.env, "owner", MAX, limit({ resetsAt: NOW + 30 * 24 * HOUR }));
    const [max] = await quota(h);
    expect(max!.session.measured).toBe(true);
    expect(max!.limit.resetsAt).toBeNull();
  });

  it("pauses until the reset of a rejected turn when the CLI's words name no time", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const h = apiHarness();
    await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e-1', 'owner', 'Desktop', 'h', unixepoch() + 600, 'test')").run();
    await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json) VALUES (?, 'owner', 'e-1', 'Desktop', 'k', 'online', ?)")
      .bind(NODE, JSON.stringify({ coders: ["claude"], accounts: [{ coder: "claude", label: "Max", mode: "subscription" }] }))
      .run();
    await recordCoderLimit(h.env, "owner", MAX, limit({ status: "rejected", usedPercent: 100, resetsAt: NOW + 3 * HOUR }));
    expect(await pauseCoder(h.env, "owner", NODE, "claude", "limit", "usage limit", NOW + 60_000)).toEqual({ until: NOW + 3 * HOUR, known: true, window: "session" });
  });
});
