import type { InfraReading } from "../platform/ports.ts";

/**
 * What the host allows, per plan (ADR 0053). One catalog for the API, the settings and `pnpm ugur cf usage`; the host
 * adapter only delivers numbers under these keys. Cloudflare's numbers of 01.12.2026, from the pricing pages of each
 * product. Pure data and functions: the CLI imports this file as it is.
 */
export type PlanId = "free" | "paid";
export type QuotaUnit = "count" | "bytes" | "gbs" | "cpuMs";
/** day: resets at 00:00 UTC. month: resets with the billing period. total: what is stored right now. */
export type QuotaWindow = "day" | "month" | "total";

export interface QuotaTerm {
  limit: number;
  window: QuotaWindow;
  /** What happens above the limit: a price on the paid plan; without one the operation fails until the reset. */
  over?: { usd: number; per: number };
}

export interface Quota {
  key: string;
  service: string;
  label: string;
  unit: QuotaUnit;
  /** In which of our functions it is used up. */
  source: string;
  /** null: the plan has no amount of its own for this. */
  free: QuotaTerm | null;
  paid: QuotaTerm;
}

const MIO = 1_000_000;
const GB = 1_000_000_000;

export const QUOTAS: readonly Quota[] = [
  { key: "d1.rowsRead", service: "D1", label: "Gelesene Zeilen", unit: "count", source: "Jede Zeile, die eine Abfrage ansieht, nicht nur die der Antwort.", free: { limit: 5 * MIO, window: "day" }, paid: { limit: 25_000 * MIO, window: "month", over: { usd: 0.001, per: MIO } } },
  { key: "d1.rowsWritten", service: "D1", label: "Geschriebene Zeilen", unit: "count", source: "Jede neue oder geänderte Zeile, dazu eine je betroffenem Index.", free: { limit: 100_000, window: "day" }, paid: { limit: 50 * MIO, window: "month", over: { usd: 1, per: MIO } } },
  { key: "d1.storage", service: "D1", label: "Speicher", unit: "bytes", source: "Größe aller Datenbanken des Kontos.", free: { limit: 5 * GB, window: "total" }, paid: { limit: 5 * GB, window: "total", over: { usd: 0.75, per: GB } } },
  { key: "workers.requests", service: "Workers", label: "Anfragen", unit: "count", source: "Aufrufe der Agenten-API und des Office.", free: { limit: 100_000, window: "day" }, paid: { limit: 10 * MIO, window: "month", over: { usd: 0.3, per: MIO } } },
  { key: "workers.cpuMs", service: "Workers", label: "Rechenzeit", unit: "cpuMs", source: "CPU-Zeit aller Aufrufe.", free: null, paid: { limit: 30 * MIO, window: "month", over: { usd: 0.02, per: MIO } } },
  { key: "do.requests", service: "Durable Objects", label: "Anfragen", unit: "count", source: "Gespräche, Live-Verbindungen und Büro-Zustand.", free: { limit: 100_000, window: "day" }, paid: { limit: MIO, window: "month", over: { usd: 0.15, per: MIO } } },
  { key: "do.duration", service: "Durable Objects", label: "Laufzeit", unit: "gbs", source: "Zeit, die ein Objekt im Speicher arbeitet.", free: { limit: 13_000, window: "day" }, paid: { limit: 400_000, window: "month", over: { usd: 12.5, per: MIO } } },
  { key: "do.rowsRead", service: "Durable Objects", label: "Gelesene Zeilen", unit: "count", source: "Zustand der Gespräche in der SQLite der Objekte.", free: { limit: 5 * MIO, window: "day" }, paid: { limit: 25_000 * MIO, window: "month", over: { usd: 0.001, per: MIO } } },
  { key: "do.rowsWritten", service: "Durable Objects", label: "Geschriebene Zeilen", unit: "count", source: "Zustand der Gespräche, jeder Wecker zählt mit.", free: { limit: 100_000, window: "day" }, paid: { limit: 50 * MIO, window: "month", over: { usd: 1, per: MIO } } },
  { key: "do.storage", service: "Durable Objects", label: "Speicher", unit: "bytes", source: "SQLite aller Objekte.", free: { limit: 5 * GB, window: "total" }, paid: { limit: 5 * GB, window: "total", over: { usd: 0.2, per: GB } } },
  { key: "kv.reads", service: "KV", label: "Lesungen", unit: "count", source: "Einstellungen und Einmal-Tickets.", free: { limit: 100_000, window: "day" }, paid: { limit: 10 * MIO, window: "month", over: { usd: 0.5, per: MIO } } },
  { key: "kv.writes", service: "KV", label: "Schreibungen", unit: "count", source: "Einmal-Tickets der Anmeldung und Zwischenspeicher.", free: { limit: 1_000, window: "day" }, paid: { limit: MIO, window: "month", over: { usd: 5, per: MIO } } },
  { key: "kv.deletes", service: "KV", label: "Löschungen", unit: "count", source: "Eingelöste Tickets.", free: { limit: 1_000, window: "day" }, paid: { limit: MIO, window: "month", over: { usd: 5, per: MIO } } },
  { key: "kv.lists", service: "KV", label: "Auflistungen", unit: "count", source: "Aufräumen und Verwaltung.", free: { limit: 1_000, window: "day" }, paid: { limit: MIO, window: "month", over: { usd: 5, per: MIO } } },
  { key: "ai.neurons", service: "Workers AI", label: "Neurons", unit: "count", source: "Ersatzmodelle (Llama) und Vektoren fürs Wissen.", free: { limit: 10_000, window: "day" }, paid: { limit: 10_000, window: "day", over: { usd: 0.011, per: 1_000 } } },
  { key: "vectorize.queried", service: "Vectorize", label: "Abgefragte Dimensionen", unit: "count", source: "Wissenssuche der Agenten.", free: { limit: 30 * MIO, window: "month" }, paid: { limit: 50 * MIO, window: "month", over: { usd: 0.01, per: MIO } } },
  { key: "r2.classA", service: "R2", label: "Schreibende Operationen", unit: "count", source: "Anhänge ablegen und auflisten.", free: { limit: MIO, window: "month" }, paid: { limit: MIO, window: "month", over: { usd: 4.5, per: MIO } } },
  { key: "r2.classB", service: "R2", label: "Lesende Operationen", unit: "count", source: "Anhänge lesen.", free: { limit: 10 * MIO, window: "month" }, paid: { limit: 10 * MIO, window: "month", over: { usd: 0.36, per: MIO } } },
  { key: "r2.storage", service: "R2", label: "Speicher", unit: "bytes", source: "Anhänge und Artefakte.", free: { limit: 10 * GB, window: "total" }, paid: { limit: 10 * GB, window: "total", over: { usd: 0.015, per: GB } } },
];

/** The plan as `pnpm ugur cf sync` read it from the account and stored it under this KV key. */
export const PLAN_KEY = "infra:plan";

export interface HostPlan {
  plan: PlanId;
  /** Name of the plan at the host, e.g. "Workers Paid". */
  label: string;
  /** Fixed price per month. */
  usdPerMonth: number;
  /** Start of a billing period, YYYY-MM-DD; later periods follow month by month. */
  periodStart: string | null;
  /** First day of this plan, YYYY-MM-DD. */
  since: string | null;
  /** When the CLI last read it; null: never, the free plan is only assumed. */
  syncedAt: number | null;
  /** Names of databases by id, so the breakdown does not show bare ids. */
  databases?: Record<string, string>;
}

export const ASSUMED_PLAN: HostPlan = { plan: "free", label: "Workers Free (angenommen)", usdPerMonth: 0, periodStart: null, since: null, syncedAt: null };

const DAY_MS = 86_400_000;
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

/** A stored plan, or the assumed one when there is none or it cannot be read. */
export function parsePlan(value: unknown): HostPlan {
  const plan = (value ?? {}) as Partial<HostPlan>;
  const day = (text: unknown) => (typeof text === "string" && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null);
  if (plan.plan !== "free" && plan.plan !== "paid") return ASSUMED_PLAN;
  return {
    plan: plan.plan,
    label: typeof plan.label === "string" ? plan.label : plan.plan,
    usdPerMonth: typeof plan.usdPerMonth === "number" ? plan.usdPerMonth : 0,
    periodStart: day(plan.periodStart),
    since: day(plan.since),
    syncedAt: typeof plan.syncedAt === "number" ? plan.syncedAt : null,
    databases: plan.databases && typeof plan.databases === "object" ? plan.databases : undefined,
  };
}

/** The billing period that contains `now`: from the plan's anchor day, else the calendar month. */
export function billingPeriod(plan: HostPlan, now: number = Date.now()): { from: string; to: string; elapsedShare: number } {
  const anchor = plan.periodStart ? Number(plan.periodStart.slice(8, 10)) : 1;
  const today = new Date(now);
  const at = (monthOffset: number) => {
    const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + monthOffset, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    return Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(anchor, last));
  };
  const start = at(0) <= now ? at(0) : at(-1);
  const end = at(0) <= now ? at(1) : at(0);
  return { from: dayOf(start), to: dayOf(end - DAY_MS), elapsedShare: Math.max((now - start) / (end - start), 1 / 62) };
}

export interface QuotaState {
  key: string;
  service: string;
  label: string;
  unit: QuotaUnit;
  source: string;
  window: QuotaWindow;
  limit: number;
  used: number;
  /** Today's part, also when the window is the month. */
  today: number;
  share: number;
  warn: boolean;
  /** Where the period ends up if it goes on like this; null where that makes no sense. */
  projected: number | null;
  /** What the use above the included amount costs so far. */
  overUsd: number;
  over: { usd: number; per: number } | null;
  /** Use per day of the period, in the order of `days`. */
  perDay: number[];
  parts: { label: string; used: number }[];
}

/** From this share of a limit on, a quota warns. */
export const WARN_SHARE = 0.7;

export function quotaStates(plan: HostPlan, reading: InfraReading, now: number = Date.now()): { days: string[]; quotas: QuotaState[] } {
  const period = billingPeriod(plan, now);
  const today = dayOf(now);
  const days: string[] = [];
  for (let at = Date.parse(`${period.from}T00:00:00Z`); at <= Date.parse(`${today}T00:00:00Z`); at += DAY_MS) days.push(dayOf(at));
  const byDay = new Map(reading.days.map((entry) => [entry.day, entry.values]));
  const quotas = QUOTAS.flatMap((quota): QuotaState[] => {
    const term = quota[plan.plan];
    if (!term) return [];
    const perDay = term.window === "total" ? [] : days.map((day) => byDay.get(day)?.[quota.key] ?? 0);
    const todayUsed = byDay.get(today)?.[quota.key] ?? 0;
    const used = term.window === "total" ? (reading.stored[quota.key] ?? 0) : term.window === "day" ? todayUsed : perDay.reduce((sum, value) => sum + value, 0);
    const share = term.limit > 0 ? used / term.limit : 0;
    // A daily amount is billed on every day above it since the plan began; before that the host stopped at the limit.
    const above = term.window === "day" ? perDay.reduce((sum, value, index) => sum + ((days[index] ?? "") >= (plan.since ?? "") ? Math.max(0, value - term.limit) : 0), 0) : Math.max(0, used - term.limit);
    return [{
      key: quota.key,
      service: quota.service,
      label: quota.label,
      unit: quota.unit,
      source: quota.source,
      window: term.window,
      limit: term.limit,
      used,
      today: todayUsed,
      share,
      warn: share >= WARN_SHARE,
      projected: term.window === "month" ? used / period.elapsedShare : null,
      overUsd: term.over ? (above / term.over.per) * term.over.usd : 0,
      over: term.over ?? null,
      perDay,
      parts: [...(reading.parts[quota.key] ?? [])].sort((left, right) => right.used - left.used),
    }];
  });
  return { days, quotas };
}
