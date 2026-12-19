import { afterEach, describe, expect, it, vi } from "vitest";
import { findLocalSeat } from "../apps/api/src/nodes/implement.ts";
import { placeImplementation } from "../apps/api/src/nodes/placement.ts";
import { recordQuotaUse } from "../apps/api/src/usage/coder-quota.ts";
import { DEFAULT_PLAN_POLICY, type GateQuota, gateText, planGate, weekAllowance, withinHours } from "../apps/api/src/usage/plan-gate.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * ADR 0059, Z2: work on a plan comes in classes. The owner's conversations always run; tickets, planning and background
 * work start only while the five-hour window, the week and the hours leave room for them. A ticket that the plan holds
 * back waits for it, unless a strong API model with a key can take it on a local-first project (07.12.2026).
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Wednesday, 02.12.2026, 11:00 in Berlin.
const NOW = Date.parse("2026-12-02T10:00:00Z");
const ALWAYS = { ...DEFAULT_PLAN_POLICY, windowHours: 24 };

afterEach(() => vi.useRealTimers());

const quota = (session: number, week: number, more: Partial<GateQuota["week"]> = {}): GateQuota => ({
  session: { units: session, ceiling: 10, resetsAt: NOW + 2 * HOUR },
  week: { units: week, ceiling: 100, startedAt: null, resetsAt: null, resetKnown: false, ...more },
});

describe("the gate of a plan", () => {
  it("lets each class run up to its share of the five-hour window", () => {
    expect(planGate("P0", quota(10, 100), ALWAYS, NOW)).toEqual({ ok: true });
    expect(planGate("P1", quota(8, 0), ALWAYS, NOW)).toEqual({ ok: true });
    expect(planGate("P1", quota(8.5, 0), ALWAYS, NOW)).toEqual({ ok: false, why: "session", until: NOW + 2 * HOUR });
    expect(planGate("P2", quota(6.9, 0), ALWAYS, NOW).ok).toBe(true);
    expect(planGate("P2", quota(7, 0), ALWAYS, NOW).ok).toBe(false);
    expect(planGate("P3", quota(5, 0), ALWAYS, NOW).ok).toBe(false);
  });

  it("knows nothing to hold back before a ceiling is learned", () => {
    const unknown: GateQuota = { session: { units: 50, ceiling: null, resetsAt: null }, week: { units: 500, ceiling: null, startedAt: null, resetsAt: null, resetKnown: false } };
    expect(planGate("P3", unknown, ALWAYS, NOW)).toEqual({ ok: true });
  });

  it("keeps the owner's reserve of a rolling week", () => {
    expect(weekAllowance(quota(0, 0).week, ALWAYS, "P1", NOW)).toBeCloseTo(70);
    expect(planGate("P1", quota(0, 69), ALWAYS, NOW).ok).toBe(true);
    expect(planGate("P1", quota(0, 70), ALWAYS, NOW)).toEqual({ ok: false, why: "week", until: null });
    // Background work stays ten points below.
    expect(planGate("P3", quota(0, 60), ALWAYS, NOW).ok).toBe(false);
  });

  it("spreads a week with a known reset over its days, with a day's head start", () => {
    const week = { startedAt: NOW - 2 * DAY, resetsAt: NOW + 5 * DAY, resetKnown: true };
    // Two days in: three of seven days may be used, of 70 %.
    expect(weekAllowance(quota(0, 0, week).week, ALWAYS, "P1", NOW)).toBeCloseTo(30);
    expect(planGate("P1", quota(0, 29, week), ALWAYS, NOW).ok).toBe(true);
    const held = planGate("P1", quota(0, 40, week), ALWAYS, NOW);
    // 40 units are the plan's share after 4 of 7 days, so three days after the start: tomorrow at this time.
    expect(held).toEqual({ ok: false, why: "week", until: NOW + DAY });
  });

  it("starts unattended work only in the owner's hours", () => {
    const night = { ...DEFAULT_PLAN_POLICY, windowStartHour: 6, windowHours: 18 };
    expect(withinHours(night, NOW)).toEqual({ ok: true, opensAt: null });
    // 23:30 in Berlin: past midnight is closed, it opens at 6:00.
    const late = Date.parse("2026-12-02T23:30:00Z");
    expect(withinHours(night, late)).toEqual({ ok: false, opensAt: Date.parse("2026-12-03T05:00:00Z") });
    expect(planGate("P1", quota(0, 0), night, late)).toEqual({ ok: false, why: "hours", until: Date.parse("2026-12-03T05:00:00Z") });
    expect(planGate("P0", quota(0, 0), night, late)).toEqual({ ok: true });
    // A window across midnight.
    expect(withinHours({ ...night, windowStartHour: 20, windowHours: 10 }, late).ok).toBe(true);
  });

  it("reads the hours from the owner's clock, in winter and in summer", () => {
    const open = (iso: string) => withinHours(DEFAULT_PLAN_POLICY, Date.parse(iso)).ok;
    // Winter, Berlin is an hour ahead of UTC: open from 6:00, closed from 0:00.
    expect([open("2026-12-03T04:59:00Z"), open("2026-12-03T05:00:00Z"), open("2026-12-03T22:59:00Z"), open("2026-12-03T23:00:00Z")]).toEqual([false, true, true, false]);
    // Summer, two hours ahead.
    expect([open("2026-07-01T03:59:00Z"), open("2026-07-01T04:00:00Z"), open("2026-07-01T21:59:00Z"), open("2026-07-01T22:00:00Z")]).toEqual([false, true, true, false]);
  });

  it("says why in the owner's words", () => {
    expect(gateText({ ok: false, why: "hours", until: Date.parse("2026-12-03T05:00:00Z") }, "P1", DEFAULT_PLAN_POLICY, "Max")).toBe("Tickets über das Abo „Max“ starten nur zwischen 6 und 0 Uhr; es wartet bis Do., 06:00.");
    expect(gateText({ ok: false, why: "session", until: null }, "P2", DEFAULT_PLAN_POLICY, "Max")).toBe("Das 5-Stunden-Fenster des Abos „Max“ ist für Planung voll (ab 70 %); es wartet.");
  });
});

const NODE = "d6fd9abe-5902-40bc-a333-d2176ffbb709";

/** A machine on a plan; without a policy the owner saved none and the defaults apply. */
async function machine(policy?: { reservePercent: number; windowStartHour: number; windowHours: number }, env: Record<string, unknown> = {}) {
  const h = apiHarness({ NODE_SESSIONS: { get: () => ({}) }, ...env });
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode, model_policy) VALUES ('mnp', 'owner', 'P', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only', 'open')").run();
  await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'mnp', 'max')").run();
  await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'R', 'h', unixepoch() + 600, 'test')").run();
  await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at, active_session_id) VALUES (?, 'owner', 'e1', 'Desktop', 'k', 'online', ?, unixepoch(), 's1')")
    .bind(NODE, JSON.stringify({ containers: { available: true }, coders: ["claude"], jobs: ["implement", "ask"], accounts: [{ coder: "claude", label: "Max", mode: "subscription" }] }))
    .run();
  if (!policy) return h;
  const saved = await h.request("/api/usage/quota/policy", { method: "PUT", body: { ...policy, version: 0 }, headers: { "x-portal-scopes": "organization:write" } });
  expect(saved.status).toBe(200);
  return h;
}

/** The plan has used `share` of its learned five-hour window. */
async function used(h: Awaited<ReturnType<typeof machine>>, share: number) {
  await recordQuotaUse(h.env, "owner", "claude", "Max", share * 10, 1_000);
  await h.db.prepare("UPDATE coder_quota SET session_ceiling = 10 WHERE coder = 'claude' AND account = 'Max'").run();
}

describe("a machine whose plan is held back", () => {
  it("lets the ticket wait, answers the owner, and hands planning to the cloud", async () => {
    const h = await machine({ reservePercent: 30, windowStartHour: 0, windowHours: 24 });
    expect(await placeImplementation(h.env, "owner", "mnp", null)).toMatchObject({ where: "local", seat: { nodeId: NODE, coder: "claude" } });

    await used(h, 0.9);
    const ticket = await placeImplementation(h.env, "owner", "mnp", null);
    expect(ticket).toEqual({ where: "wait", cause: "quota", reason: expect.stringContaining("Das 5-Stunden-Fenster des Abos „Max“ ist für Tickets voll (ab 85 %)") });
    // The owner's question still goes to the machine; planning yields and the cloud plans.
    expect(await findLocalSeat(h.env, "owner", "mnp", { kind: "ask", klass: "P0" })).toMatchObject({ nodeId: NODE });
    expect(await findLocalSeat(h.env, "owner", "mnp", { kind: "ask", klass: "P2" })).toMatchObject({ throttled: true });

    const view = (await h.request("/api/usage/quota")).body as { accounts: { gates: { klass: string; ok: boolean }[] }[]; policy: { reservePercent: number } };
    expect(view.accounts[0]!.gates.map((gate) => [gate.klass, gate.ok])).toEqual([["P0", true], ["P1", false], ["P2", false], ["P3", false]]);
    expect(view.policy.reservePercent).toBe(30);
  });

  it("hands the ticket to the cloud where a strong API model has a key, unless the project works only on machines (07.12.2026)", async () => {
    // Ugur chose the API with a daily budget for when his plan is full; the key is only a placeholder, nothing is called.
    const h = await machine({ reservePercent: 30, windowStartHour: 0, windowHours: 24 }, { ANTHROPIC_API_KEY: "test-key" });
    await used(h, 0.9);
    expect(await placeImplementation(h.env, "owner", "mnp", null)).toEqual({ where: "cloud", reason: expect.stringMatching(/ist für Tickets voll .* Die Cloud übernimmt mit einem API-Modell\.$/) });
    // "Nur Rechner" keeps the ticket for the machine, and a ticket that names its seat waits for it.
    await h.db.prepare("UPDATE projects SET placement = 'local-only' WHERE id = 'mnp'").run();
    expect(await placeImplementation(h.env, "owner", "mnp", null)).toMatchObject({ where: "wait", cause: "quota" });
  });

  it("holds unattended work outside the owner's hours", async () => {
    // One hour that is never now: the window starts in the next hour and lasts one.
    const next = (Number(new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", hourCycle: "h23", hour: "numeric" }).format(Date.now())) + 2) % 24;
    const h = await machine({ reservePercent: 30, windowStartHour: next, windowHours: 1 });
    expect(await placeImplementation(h.env, "owner", "mnp", null)).toEqual({ where: "wait", cause: "quota", reason: expect.stringContaining(`Tickets über das Abo „Max“ starten nur zwischen ${next} und`) });
  });

  it("follows the default hours when the owner saved none: by day the machine takes the ticket, at night it waits", async () => {
    const h = await machine();
    vi.useFakeTimers({ toFake: ["Date"] });
    const at = async (iso: string) => {
      vi.setSystemTime(Date.parse(iso));
      // By this clock the machine reported in just now.
      await h.db.prepare("UPDATE execution_nodes SET last_seen_at = ?").bind(Math.floor(Date.now() / 1000)).run();
      return placeImplementation(h.env, "owner", "mnp", null);
    };
    // Thursday, 03.12.2026, 12:00 in Berlin.
    expect(await at("2026-12-03T11:00:00Z")).toMatchObject({ where: "local", seat: { nodeId: NODE, coder: "claude" } });
    // The same day, 03:00: the ticket waits and says until when. The owner's question is answered all the same.
    expect(await at("2026-12-03T02:00:00Z")).toEqual({ where: "wait", cause: "quota", reason: "Tickets über das Abo „Max“ starten nur zwischen 6 und 0 Uhr; es wartet bis Do., 06:00." });
    expect(await findLocalSeat(h.env, "owner", "mnp", { kind: "ask", klass: "P0" })).toMatchObject({ nodeId: NODE });
    // 06:00: the hours begin.
    expect(await at("2026-12-03T05:00:00Z")).toMatchObject({ where: "local" });
  });
});

describe("the owner's rules for the plans", () => {
  it("are the defaults until saved, only the owner saves them, and a stale version is refused", async () => {
    const h = apiHarness();
    expect((await h.request("/api/usage/quota/policy")).body).toEqual({ ...DEFAULT_PLAN_POLICY, version: 0 });
    const body = { reservePercent: 40, windowStartHour: 7, windowHours: 16, version: 0 };
    expect((await h.request("/api/usage/quota/policy", { method: "PUT", body })).status).toBe(403);
    const owner = { "x-portal-scopes": "organization:write" };
    expect((await h.request("/api/usage/quota/policy", { method: "PUT", body: { ...body, reservePercent: 95 }, headers: owner })).status).toBe(400);
    expect((await h.request("/api/usage/quota/policy", { method: "PUT", body: { ...body, windowHours: 0 }, headers: owner })).status).toBe(400);
    expect((await h.request("/api/usage/quota/policy", { method: "PUT", body, headers: owner })).body).toMatchObject({ reservePercent: 40, windowStartHour: 7, windowHours: 16, version: 1 });
    expect((await h.request("/api/usage/quota/policy", { method: "PUT", body, headers: owner })).status).toBe(409);
  });
});
