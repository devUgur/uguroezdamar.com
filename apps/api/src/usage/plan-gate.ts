/**
 * Who may use a plan now (ADR 0059, Z2). Work comes in four classes; a run on a plan starts only while its window and
 * its week leave room for its class, and while unattended work is allowed at this hour. Pure: the caller hands in the
 * quota as the platform sees it (usage/coder-quota.ts) and the owner's policy.
 *
 * - P0: the owner's conversations and questions. Always.
 * - P1: tickets of an approved sprint and their rework. Up to 85 % of the five-hour window.
 * - P2: planning, review, milestone, onboarding. Up to 70 %.
 * - P3: background work (triage with a model, radar). Up to 50 %, and ten points of the week below the plan.
 *
 * The week follows a plan: by a point of the week, the share used may be the elapsed share of it, plus a day's head
 * start, times what the owner does not reserve. So the platform neither spends the week early nor leaves it unused.
 * Without a learned ceiling there is no percentage, and only the hours hold work back.
 */
export const QUOTA_CLASSES = ["P0", "P1", "P2", "P3"] as const;
export type QuotaClass = (typeof QUOTA_CLASSES)[number];

export const CLASS_LABELS: Record<QuotaClass, string> = { P0: "Gespräche", P1: "Tickets", P2: "Planung", P3: "Hintergrund" };
/** The share of the five-hour window up to which a class starts. */
export const SESSION_LIMITS: Record<QuotaClass, number | null> = { P0: null, P1: 85, P2: 70, P3: 50 };
/** Points of the week a class keeps below the plan. */
const WEEK_MARGIN: Record<QuotaClass, number> = { P0: 0, P1: 0, P2: 0, P3: 10 };

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

export interface PlanPolicy {
  /** Share of each week left for the owner, in percent. */
  reservePercent: number;
  /** First hour of the day (in timeZone) in which unattended runs start. */
  windowStartHour: number;
  /** How many hours from then; 24 means always. */
  windowHours: number;
  timeZone: string;
}

export const DEFAULT_PLAN_POLICY: PlanPolicy = { reservePercent: 30, windowStartHour: 6, windowHours: 18, timeZone: "Europe/Berlin" };

export interface GateQuota {
  session: { units: number; ceiling: number | null; resetsAt: number | null };
  week: { units: number; ceiling: number | null; startedAt: number | null; resetsAt: number | null; resetKnown: boolean };
}

/** `warning`: the plan itself said it is close to its limit (ADR 0061, R1). */
export type GateWhy = "hours" | "session" | "week" | "warning";
export type Gate = { ok: true } | { ok: false; why: GateWhy; /** When it is likely to open again; null when unknown. */ until: number | null };

/** The hour of the day in a zone. */
function hourIn(at: number, zone: string): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", hour: "numeric", minute: "numeric" }).formatToParts(at);
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value ?? 0);
  return { hour: part("hour") % 24, minute: part("minute") };
}

/** Whether unattended work may start at this moment, and if not, when the hours begin again. */
export function withinHours(policy: PlanPolicy, now: number): { ok: boolean; opensAt: number | null } {
  if (policy.windowHours >= 24) return { ok: true, opensAt: null };
  const { hour, minute } = hourIn(now, policy.timeZone);
  const since = (hour - policy.windowStartHour + 24) % 24;
  if (since < policy.windowHours) return { ok: true, opensAt: null };
  // Hours until the start, to the full hour; daylight saving changes may shift it by one, which a later check corrects.
  const until = (24 - since) * HOUR_MS - minute * 60_000;
  return { ok: false, opensAt: Math.floor((now + until) / 60_000) * 60_000 };
}

/** How much of the week the plan allows by now, in units; null without a ceiling. */
export function weekAllowance(quota: GateQuota["week"], policy: PlanPolicy, klass: QuotaClass, now: number): number | null {
  if (quota.ceiling === null) return null;
  const share = 1 - policy.reservePercent / 100;
  // A rolling week has no beginning to pace from: only the reserve holds.
  const elapsed = quota.resetKnown && quota.startedAt !== null ? Math.min(1, (now - quota.startedAt + DAY_MS) / WEEK_MS) : 1;
  return quota.ceiling * (share * elapsed - WEEK_MARGIN[klass] / 100);
}

export function planGate(klass: QuotaClass, quota: GateQuota, policy: PlanPolicy, now: number): Gate {
  if (klass === "P0") return { ok: true };
  const hours = withinHours(policy, now);
  if (!hours.ok) return { ok: false, why: "hours", until: hours.opensAt };

  const limit = SESSION_LIMITS[klass];
  if (limit !== null && quota.session.ceiling !== null && (quota.session.units / quota.session.ceiling) * 100 >= limit) {
    return { ok: false, why: "session", until: quota.session.resetsAt };
  }

  const allowance = weekAllowance(quota.week, policy, klass, now);
  if (allowance !== null && quota.week.units >= allowance) {
    let until: number | null = quota.week.resetsAt;
    // On a paced week the allowance grows by the hour: the moment it passes what is used.
    if (quota.week.resetKnown && quota.week.startedAt !== null && quota.week.ceiling) {
      const share = 1 - policy.reservePercent / 100;
      const needed = (quota.week.units / quota.week.ceiling + WEEK_MARGIN[klass] / 100) / share;
      const at = quota.week.startedAt + needed * WEEK_MS - DAY_MS;
      if (needed < 1 && at > now) until = Math.min(at, quota.week.resetsAt ?? at);
    }
    return { ok: false, why: "week", until };
  }
  return { ok: true };
}

const clock = (ms: number, zone: string) => new Date(ms).toLocaleString("de-DE", { timeZone: zone, weekday: "short", hour: "2-digit", minute: "2-digit" });

/** The sentence for a closed gate, as the Office and a waiting step show it. */
export function gateText(gate: Exclude<Gate, { ok: true }>, klass: QuotaClass, policy: PlanPolicy, account: string): string {
  const until = gate.until === null ? "" : ` bis ${clock(gate.until, policy.timeZone)}`;
  const what = CLASS_LABELS[klass];
  if (gate.why === "hours") {
    const end = (policy.windowStartHour + policy.windowHours) % 24;
    return `${what} über das Abo „${account}“ starten nur zwischen ${policy.windowStartHour} und ${end} Uhr; es wartet${until}.`;
  }
  if (gate.why === "warning") return `Das Abo „${account}“ meldet, dass es bald an seine Grenze kommt; ${what} warten${until}.`;
  if (gate.why === "session") return `Das 5-Stunden-Fenster des Abos „${account}“ ist für ${what} voll (ab ${SESSION_LIMITS[klass]} %); es wartet${until}.`;
  return `Das Abo „${account}“ hat diese Woche seinen Anteil für ${what} verbraucht (${policy.reservePercent} % bleiben dir); es wartet${until}.`;
}
