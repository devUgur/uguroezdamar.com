import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { type CoderQuotaView, quotaOverview } from "./coder-quota.ts";
import { CLASS_LABELS, DEFAULT_PLAN_POLICY, type Gate, type GateQuota, gateText, planGate, type PlanPolicy, QUOTA_CLASSES, type QuotaClass, withinHours } from "./plan-gate.ts";

/**
 * The owner's policy for the plans (ADR 0059, Z2), stored per tenant (`plan_policy`), and the read side that tells for
 * each plan account which classes of work it takes now.
 */
export interface StoredPlanPolicy extends PlanPolicy {
  /** 0 before the owner saved one: the defaults apply. */
  version: number;
}

export async function planPolicy(env: Env, tenantId: string): Promise<StoredPlanPolicy> {
  const row = await env.DB.prepare("SELECT reserve_percent, window_start_hour, window_hours, version FROM plan_policy WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ reserve_percent: number | string; window_start_hour: number | string; window_hours: number | string; version: number | string }>();
  if (!row) return { ...DEFAULT_PLAN_POLICY, version: 0 };
  return { ...DEFAULT_PLAN_POLICY, reservePercent: Number(row.reserve_percent), windowStartHour: Number(row.window_start_hour), windowHours: Number(row.window_hours), version: Number(row.version) };
}

/** What a class may do on an account now; the sentence only when it may not. */
export interface ClassGate {
  klass: QuotaClass;
  label: string;
  ok: boolean;
  until: number | null;
  text: string | null;
}

export interface QuotaWithGates extends CoderQuotaView {
  gates: ClassGate[];
}

/**
 * The quota as the gate reads it: a measured share of a window stands in as units of a ceiling of 100 (ADR 0061, R1).
 * A report that names no window counts for the session, whose thresholds are the stricter ones.
 */
export function gateQuota(quota: CoderQuotaView): GateQuota {
  const sessionShare = quota.session.measured ? quota.session.usedPercent : quota.limit?.usedPercent ?? null;
  return {
    session: sessionShare !== null ? { units: sessionShare, ceiling: 100, resetsAt: quota.session.resetsAt ?? quota.limit?.resetsAt ?? null } : quota.session,
    week: quota.week.measured && quota.week.usedPercent !== null ? { ...quota.week, units: quota.week.usedPercent, ceiling: 100 } : quota.week,
  };
}

/** Classes that wait as soon as the plan warns; conversations and tickets go on until the thresholds. */
const HELD_BY_WARNING: ReadonlySet<QuotaClass> = new Set(["P2", "P3"]);

export function gatesOf(quota: CoderQuotaView, policy: PlanPolicy, now: number): ClassGate[] {
  const read = gateQuota(quota);
  return QUOTA_CLASSES.map((klass) => {
    const warned = quota.limit?.status === "warning" && HELD_BY_WARNING.has(klass);
    const gate: Gate = quota.pausedUntil
      ? { ok: false, why: "session", until: quota.pausedUntil }
      : warned && withinHours(policy, now).ok
        ? { ok: false, why: "warning", until: quota.limit?.resetsAt ?? null }
        : planGate(klass, read, policy, now);
    if (gate.ok) return { klass, label: CLASS_LABELS[klass], ok: true, until: null, text: null };
    // A paused plan takes nothing, not even a conversation: the plan itself said no.
    const text = quota.pausedUntil ? `Das Abo „${quota.account}“ hat „Limit“ gemeldet und pausiert.` : gateText(gate, klass, policy, quota.account);
    return { klass, label: CLASS_LABELS[klass], ok: false, until: gate.until, text };
  });
}

/** GET /api/usage/quota: every plan account with its windows and what it takes now, and the policy. */
export async function quotaView(env: Env, tenantId: string, now: number = Date.now()): Promise<{ accounts: QuotaWithGates[]; policy: StoredPlanPolicy }> {
  const [accounts, policy] = await Promise.all([quotaOverview(env, tenantId, now), planPolicy(env, tenantId)]);
  return { accounts: accounts.map((quota) => ({ ...quota, gates: gatesOf(quota, policy, now) })), policy };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

const whole = (value: unknown, min: number, max: number): number | null => (Number.isInteger(value) && (value as number) >= min && (value as number) <= max ? (value as number) : null);

/** /api/usage/quota (GET) and /api/usage/quota/policy (PUT, owner only). */
export async function handleQuota(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (path === "/api/usage/quota" && request.method === "GET") return json(await quotaView(env, caller.tenantId));
  if (path !== "/api/usage/quota/policy") return null;
  if (request.method === "GET") return json(await planPolicy(env, caller.tenantId));
  if (request.method !== "PUT") return json({ error: "Methode nicht erlaubt" }, 405);
  if (!caller.scopes.includes("organization:write")) return json({ error: "Nur der Owner darf die Regeln der Abos ändern." }, 403);

  let input: { reservePercent?: unknown; windowStartHour?: unknown; windowHours?: unknown; version?: unknown };
  try {
    input = (await request.json()) as typeof input;
  } catch {
    return json({ error: "Ungültiger JSON-Body." }, 400);
  }
  const reserve = whole(input.reservePercent, 0, 90);
  const start = whole(input.windowStartHour, 0, 23);
  const hours = whole(input.windowHours, 1, 24);
  if (reserve === null) return json({ error: "Reserve: ganze Prozent von 0 bis 90." }, 400);
  if (start === null || hours === null) return json({ error: "Betriebsfenster: Beginn 0 bis 23 Uhr, Dauer 1 bis 24 Stunden." }, 400);

  const current = await planPolicy(env, caller.tenantId);
  if (Number(input.version ?? 0) !== current.version) return json({ error: "Die Regeln wurden zwischenzeitlich geändert. Bitte neu laden." }, 409);
  await env.DB.prepare(
    `INSERT INTO plan_policy (tenant_id, reserve_percent, window_start_hour, window_hours, version, updated_by) VALUES (?, ?, ?, ?, 1, ?)
     ON CONFLICT (tenant_id) DO UPDATE SET reserve_percent = excluded.reserve_percent, window_start_hour = excluded.window_start_hour,
       window_hours = excluded.window_hours, version = plan_policy.version + 1, updated_by = excluded.updated_by, updated_at = unixepoch()`,
  ).bind(caller.tenantId, reserve, start, hours, caller.actor).run();
  await emit(env, { tenantId: caller.tenantId, type: "limits_changed", data: { scope: "plans", reservePercent: reserve, windowStartHour: start, windowHours: hours, by: caller.actor } });
  return json(await planPolicy(env, caller.tenantId));
}
