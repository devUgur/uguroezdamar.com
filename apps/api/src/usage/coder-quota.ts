import type { Env } from "../env.ts";
import { type CatalogModel, DEFAULT_MODEL_CONFIG, DEFAULT_PAID_PRICE } from "../models/config.ts";
import type { Usage } from "../models/port.ts";
import { costOf, effectivePrice, type ModelPrice } from "../models/pricing.ts";
import { type LimitNotice, parseLimitNotice, type QuotaWindow } from "./limit-notice.ts";

/**
 * The quota of a plan on the machines (ADR 0059, Z1). A plan has a five-hour window and a week; the provider publishes
 * neither the amount nor an interface to read what is left. So the platform counts what its own runs used per account,
 * learns the ceiling from each time the plan said "limit", and pauses an account until the time the CLI named, or a
 * cautious guess. The owner's own chat on the same plan uses the same quota and stays invisible here: every number is an
 * estimate from below, and the Office says so.
 *
 * Since ADR 0061 (R1) the plan reports its own share with each model turn, when the CLI passes it on. A measured share
 * replaces the estimate while its window is open; it also counts what the owner used elsewhere on the plan.
 *
 * Units are dollars at the provider's API list price ("what it would have cost"): one scale across models, in which
 * Opus weighs more than Sonnet and cached input little.
 */
export const SESSION_MS = 5 * 3_600_000;
export const WEEK_MS = 7 * 86_400_000;
const HOUR_MS = 3_600_000;
/** Without a time from the CLI the pause is a guess: long enough not to try again at once, short enough to waste little. */
const GUESS_MIN_MS = 15 * 60_000;
const GUESS_MAX_MS = 90 * 60_000;
/** How much a new hit moves the learned ceiling. */
const LEARN = 0.3;

const ALL_MODELS: CatalogModel[] = Object.values(DEFAULT_MODEL_CONFIG.providers).flatMap((provider) => provider.models);
const CLAUDE_MODELS = DEFAULT_MODEL_CONFIG.providers.anthropic?.models ?? [];

const priced = (model: CatalogModel | undefined): ModelPrice | null =>
  model && model.inputUsdPerM !== undefined && model.outputUsdPerM !== undefined ? { ...model, inputUsdPerM: model.inputUsdPerM, outputUsdPerM: model.outputUsdPerM } : null;

/** The list price a CLI's model would have had: the catalog's entry, else its Claude family, else the high default. */
export function listPrice(model: string): ModelPrice {
  const id = model.toLowerCase();
  const family = ["opus", "sonnet", "haiku"].find((name) => id.includes(name));
  return priced(ALL_MODELS.find((entry) => entry.id === id)) ?? (family ? priced(CLAUDE_MODELS.find((entry) => entry.id.includes(family))) : null) ?? DEFAULT_PAID_PRICE;
}

export function quotaUnits(model: string, usage: Usage, at: number = Date.now()): number {
  return costOf(usage, effectivePrice(listPrice(model), usage.inputTokens, new Date(at))).costUsd;
}

/** The learned ceiling after one more hit: the first hit sets it, later ones move it by a share. */
export function nextCeiling(previous: number | null, observed: number): number | null {
  if (!(observed > 0)) return previous;
  return previous === null ? observed : previous * (1 - LEARN) + observed * LEARN;
}

export interface QuotaState {
  session_start: number | null;
  session_units: number;
  session_resets_at: number | null;
}

/** When the current session window closes, or null when none is open. */
export function sessionEnd(state: QuotaState): number | null {
  if (state.session_resets_at !== null) return state.session_resets_at;
  return state.session_start === null ? null : state.session_start + SESSION_MS;
}

/** The session after using `units` at `now`: a closed window starts a new one with this run. */
export function advanceSession(state: QuotaState, units: number, now: number): QuotaState {
  const end = sessionEnd(state);
  if (end === null || now >= end) return { session_start: now, session_units: units, session_resets_at: null };
  return { ...state, session_units: state.session_units + units };
}

/** Where the current week began: from the known reset, which repeats weekly, or simply the last seven days. */
export function weekStart(weekResetsAt: number | null, now: number): { since: number; resetsAt: number | null } {
  if (weekResetsAt === null) return { since: now - WEEK_MS, resetsAt: null };
  const behind = weekResetsAt <= now ? Math.floor((now - weekResetsAt) / WEEK_MS) + 1 : -Math.floor((weekResetsAt - now - 1) / WEEK_MS);
  const resetsAt = weekResetsAt + behind * WEEK_MS;
  return { since: resetsAt - WEEK_MS, resetsAt };
}

interface QuotaRow extends QuotaState {
  coder: string;
  account: string;
  session_ceiling: number | null;
  week_ceiling: number | null;
  week_resets_at: number | null;
  hits: number;
  last_hit_at: number | null;
  last_hit_window: QuotaWindow | null;
  paused_until: number | null;
  session_measured: number | null;
  session_measured_at: number | null;
  week_measured: number | null;
  week_measured_at: number | null;
  limit_status: LimitStatus | null;
  limit_percent: number | null;
  limit_resets_at: number | null;
  limit_at: number | null;
}

export type LimitStatus = "allowed" | "warning" | "rejected";

const COLUMNS =
  "coder, account, session_start, session_units, session_ceiling, session_resets_at, week_ceiling, week_resets_at, hits, last_hit_at, last_hit_window, paused_until, " +
  "session_measured, session_measured_at, week_measured, week_measured_at, limit_status, limit_percent, limit_resets_at, limit_at";
const hourOf = (at: number) => Math.floor(at / HOUR_MS);
const num = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

/** Postgres answers BIGINT and sums as text in places; D1 as numbers. */
function readRow(row: Record<string, unknown>): QuotaRow {
  return {
    coder: String(row.coder),
    account: String(row.account),
    session_start: num(row.session_start),
    session_units: Number(row.session_units ?? 0),
    session_ceiling: num(row.session_ceiling),
    session_resets_at: num(row.session_resets_at),
    week_ceiling: num(row.week_ceiling),
    week_resets_at: num(row.week_resets_at),
    hits: Number(row.hits ?? 0),
    last_hit_at: num(row.last_hit_at),
    last_hit_window: row.last_hit_window === "session" || row.last_hit_window === "week" ? row.last_hit_window : null,
    paused_until: num(row.paused_until),
    session_measured: num(row.session_measured),
    session_measured_at: num(row.session_measured_at),
    week_measured: num(row.week_measured),
    week_measured_at: num(row.week_measured_at),
    limit_status: row.limit_status === "allowed" || row.limit_status === "warning" || row.limit_status === "rejected" ? row.limit_status : null,
    limit_percent: num(row.limit_percent),
    limit_resets_at: num(row.limit_resets_at),
    limit_at: num(row.limit_at),
  };
}

async function loadRow(env: Env, tenantId: string, coder: string, account: string): Promise<QuotaRow | null> {
  const row = await env.DB.prepare(`SELECT ${COLUMNS} FROM coder_quota WHERE tenant_id = ? AND coder = ? AND account = ?`).bind(tenantId, coder, account).first<Record<string, unknown>>();
  return row ? readRow(row) : null;
}

async function saveRow(env: Env, tenantId: string, row: QuotaRow, now: number): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO coder_quota (tenant_id, ${COLUMNS}, updated_at) VALUES (${Array.from({ length: 22 }, () => "?").join(", ")})
     ON CONFLICT (tenant_id, coder, account) DO UPDATE SET
       session_start = excluded.session_start, session_units = excluded.session_units, session_ceiling = excluded.session_ceiling,
       session_resets_at = excluded.session_resets_at, week_ceiling = excluded.week_ceiling, week_resets_at = excluded.week_resets_at,
       hits = excluded.hits, last_hit_at = excluded.last_hit_at, last_hit_window = excluded.last_hit_window,
       paused_until = excluded.paused_until, session_measured = excluded.session_measured, session_measured_at = excluded.session_measured_at,
       week_measured = excluded.week_measured, week_measured_at = excluded.week_measured_at, limit_status = excluded.limit_status,
       limit_percent = excluded.limit_percent, limit_resets_at = excluded.limit_resets_at, limit_at = excluded.limit_at, updated_at = excluded.updated_at`,
  )
    .bind(
      tenantId, row.coder, row.account, row.session_start, row.session_units, row.session_ceiling, row.session_resets_at, row.week_ceiling, row.week_resets_at, row.hits, row.last_hit_at, row.last_hit_window, row.paused_until,
      row.session_measured, row.session_measured_at, row.week_measured, row.week_measured_at, row.limit_status, row.limit_percent, row.limit_resets_at, row.limit_at, now,
    )
    .run();
}

const emptyRow = (coder: string, account: string): QuotaRow => ({
  coder, account, session_start: null, session_units: 0, session_ceiling: null, session_resets_at: null, week_ceiling: null, week_resets_at: null, hits: 0, last_hit_at: null, last_hit_window: null, paused_until: null,
  session_measured: null, session_measured_at: null, week_measured: null, week_measured_at: null, limit_status: null, limit_percent: null, limit_resets_at: null, limit_at: null,
});

/** The units of the week per account since its start. */
async function weekUnits(env: Env, tenantId: string, rows: readonly Pick<QuotaRow, "coder" | "account" | "week_resets_at">[], now: number): Promise<Map<string, number>> {
  const sums = new Map<string, number>();
  if (!rows.length) return sums;
  const { results } = await env.DB.prepare("SELECT coder, account, hour, units FROM coder_usage_hourly WHERE tenant_id = ? AND hour > ?")
    .bind(tenantId, hourOf(now - WEEK_MS) - 1)
    .all<{ coder: string; account: string; hour: number | string; units: number | string }>();
  for (const row of rows) {
    const since = hourOf(weekStart(row.week_resets_at, now).since);
    const units = results.filter((entry) => entry.coder === row.coder && entry.account === row.account && Number(entry.hour) >= since).reduce((sum, entry) => sum + Number(entry.units), 0);
    sums.set(`${row.coder}|${row.account}`, units);
  }
  return sums;
}

/** One model turn of a plan: counted in its hour and its session. A turn that ran also ends a pause: the plan works again. */
export async function recordQuotaUse(env: Env, tenantId: string, coder: string, account: string, units: number, tokens: number, now: number = Date.now()): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO coder_usage_hourly (tenant_id, coder, account, hour, units, tokens) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, coder, account, hour) DO UPDATE SET units = coder_usage_hourly.units + excluded.units, tokens = coder_usage_hourly.tokens + excluded.tokens`,
  )
    .bind(tenantId, coder, account, hourOf(now), units, tokens)
    .run();
  const row = (await loadRow(env, tenantId, coder, account)) ?? emptyRow(coder, account);
  await saveRow(env, tenantId, { ...row, ...advanceSession(row, units, now), paused_until: null }, now);
}

/** What a CLI passed on from its plan about one model turn (ADR 0061, R1); the shape of a `limit` item. */
export interface PlanMeasure {
  status: LimitStatus;
  window: QuotaWindow | null;
  usedPercent: number | null;
  resetsAt: number | null;
}

/** A rejected turn's reset counts for a hit that comes this soon after it. */
const REJECTED_FRESH_MS = 15 * 60_000;

/**
 * One report of the plan about its limit. A window it names gets the measured share and, with a time, its reset; the
 * latest report of any window is kept as well, so one that names no window still counts. Times outside of what a
 * window can be are not believed: a reset more than eight days ahead or an hour past is dropped.
 */
export async function recordQuotaMeasure(env: Env, tenantId: string, coder: string, account: string, measure: PlanMeasure, now: number = Date.now()): Promise<void> {
  const resetsAt = measure.resetsAt !== null && measure.resetsAt > now - HOUR_MS && measure.resetsAt < now + WEEK_MS + 86_400_000 ? measure.resetsAt : null;
  const used = measure.usedPercent !== null && measure.usedPercent >= 0 && measure.usedPercent <= 100 ? measure.usedPercent : null;
  const row = (await loadRow(env, tenantId, coder, account)) ?? emptyRow(coder, account);
  const next: QuotaRow = { ...row, limit_status: measure.status, limit_percent: used, limit_resets_at: resetsAt, limit_at: now };
  if (measure.window === "session") {
    if (used !== null) [next.session_measured, next.session_measured_at] = [used, now];
    if (resetsAt !== null && resetsAt > now) {
      // A window the platform had not seen open, or one that began earlier than its first run: the plan knows best.
      if (sessionEnd(row) !== resetsAt) [next.session_start, next.session_units] = [resetsAt - SESSION_MS, row.session_start !== null && row.session_start >= resetsAt - SESSION_MS ? row.session_units : 0];
      next.session_resets_at = resetsAt;
    }
  } else if (measure.window === "week") {
    if (used !== null) [next.week_measured, next.week_measured_at] = [used, now];
    if (resetsAt !== null) next.week_resets_at = resetsAt;
  }
  await saveRow(env, tenantId, next, now);
}

export interface QuotaHit {
  window: QuotaWindow;
  /** No new run on this account before then. */
  pausedUntil: number;
  /** Whether the time came from the CLI's own words (or a week whose reset is known), not from a guess. */
  known: boolean;
}

/**
 * The plan said "limit": learn the ceiling of the window that ran out, keep the reset time the CLI named, and say until
 * when the account rests. Without a named window it is the session's, the common case.
 */
export async function recordQuotaHit(env: Env, tenantId: string, coder: string, account: string, text: string, now: number = Date.now()): Promise<QuotaHit> {
  const said = parseLimitNotice(text, now);
  const row = (await loadRow(env, tenantId, coder, account)) ?? emptyRow(coder, account);
  // The CLI's words name no time, but the plan just said "rejected" with one: that is the reset.
  const rejected = row.limit_status === "rejected" && row.limit_at !== null && now - row.limit_at < REJECTED_FRESH_MS && row.limit_resets_at !== null && row.limit_resets_at > now;
  const notice: LimitNotice = said.resetsAt === null && rejected ? { resetsAt: row.limit_resets_at, window: said.window ?? measuredWindow(row) } : said;
  const end = sessionEnd(row);
  const open = end !== null && now < end;
  const sessionUnits = open ? row.session_units : 0;
  const week = (await weekUnits(env, tenantId, [row], now)).get(`${coder}|${account}`) ?? 0;
  const window: QuotaWindow = notice.window ?? "session";

  const next: QuotaRow = { ...row, hits: row.hits + 1, last_hit_at: now, last_hit_window: window };
  let pausedUntil: number;
  let known = notice.resetsAt !== null;
  if (window === "session") {
    next.session_ceiling = nextCeiling(row.session_ceiling, sessionUnits);
    if (notice.resetsAt !== null) {
      // The CLI knows the window: its start is five hours before, whatever the platform saw.
      next.session_resets_at = notice.resetsAt;
      next.session_start = notice.resetsAt - SESSION_MS;
      if (!open) next.session_units = 0;
    }
    pausedUntil = notice.resetsAt ?? Math.min(Math.max(open ? end : now, now + GUESS_MIN_MS), now + GUESS_MAX_MS);
  } else {
    next.week_ceiling = nextCeiling(row.week_ceiling, week);
    if (notice.resetsAt !== null) next.week_resets_at = notice.resetsAt;
    const reset = weekStart(next.week_resets_at, now).resetsAt;
    known = reset !== null;
    pausedUntil = reset ?? now + GUESS_MAX_MS;
  }
  next.paused_until = pausedUntil;
  await saveRow(env, tenantId, next, now);
  return { window, pausedUntil, known };
}

/** The window the latest report of the plan was about, when it named one. */
function measuredWindow(row: QuotaRow): QuotaWindow | null {
  if (row.limit_at === null) return null;
  return row.week_measured_at === row.limit_at ? "week" : row.session_measured_at === row.limit_at ? "session" : null;
}

/** A measured share still describes its window: taken in the window that is open now. */
export function sessionMeasured(row: Pick<QuotaRow, "session_measured" | "session_measured_at" | "session_resets_at" | "session_start">, now: number): number | null {
  if (row.session_measured === null || row.session_measured_at === null) return null;
  const end = row.session_resets_at ?? row.session_measured_at + SESSION_MS;
  return now < end && row.session_measured_at >= end - SESSION_MS ? row.session_measured : null;
}

export function weekMeasured(row: Pick<QuotaRow, "week_measured" | "week_measured_at" | "week_resets_at">, now: number): number | null {
  if (row.week_measured === null || row.week_measured_at === null) return null;
  return row.week_measured_at >= weekStart(row.week_resets_at, now).since ? row.week_measured : null;
}

/** The latest report of the plan, while it still holds: until its reset, or an hour without one. */
export function latestLimit(row: Pick<QuotaRow, "limit_status" | "limit_percent" | "limit_resets_at" | "limit_at">, now: number): PlanReport | null {
  if (row.limit_status === null || row.limit_at === null) return null;
  const until = row.limit_resets_at ?? row.limit_at + HOUR_MS;
  return now < until ? { status: row.limit_status, usedPercent: row.limit_percent, resetsAt: row.limit_resets_at, at: row.limit_at } : null;
}

/** The plan's latest report on an account. */
export interface PlanReport {
  status: LimitStatus;
  usedPercent: number | null;
  resetsAt: number | null;
  at: number;
}

/** One window of an account as the Office shows it. */
export interface QuotaWindowView {
  units: number;
  /** Learned from earlier hits; null until the first. */
  ceiling: number | null;
  /** The plan's own share when measured in this window, else units / ceiling; null without either. */
  usedPercent: number | null;
  /** Whether usedPercent is the plan's own report rather than the estimate. */
  measured: boolean;
  startedAt: number | null;
  resetsAt: number | null;
  /** Whether resetsAt came from the CLI rather than from the platform's own first run. */
  resetKnown: boolean;
}

export interface CoderQuotaView {
  coder: string;
  account: string;
  session: QuotaWindowView;
  week: QuotaWindowView;
  hits: number;
  lastHitAt: number | null;
  lastHitWindow: QuotaWindow | null;
  /** Set while the account rests after a hit. */
  pausedUntil: number | null;
  /** The plan's latest report about its limit, while it holds; null when the CLI sent none. */
  limit: PlanReport | null;
}

const percent = (units: number, ceiling: number | null) => (ceiling && ceiling > 0 ? Math.round((units / ceiling) * 100) : null);

/** Every plan account of the tenant with its session and week, busiest week first. */
export async function quotaOverview(env: Env, tenantId: string, now: number = Date.now()): Promise<CoderQuotaView[]> {
  const { results } = await env.DB.prepare(`SELECT ${COLUMNS} FROM coder_quota WHERE tenant_id = ?`).bind(tenantId).all<Record<string, unknown>>();
  const rows = results.map(readRow);
  const weeks = await weekUnits(env, tenantId, rows, now);
  return rows
    .map((row) => {
      const end = sessionEnd(row);
      const open = end !== null && now < end;
      const sessionUnits = open ? row.session_units : 0;
      const week = weekStart(row.week_resets_at, now);
      const weekUnitsNow = weeks.get(`${row.coder}|${row.account}`) ?? 0;
      const sessionShare = sessionMeasured(row, now);
      const weekShare = weekMeasured(row, now);
      return {
        coder: row.coder,
        account: row.account,
        session: {
          units: sessionUnits,
          ceiling: row.session_ceiling,
          usedPercent: sessionShare ?? percent(sessionUnits, row.session_ceiling),
          measured: sessionShare !== null,
          startedAt: open ? row.session_start : null,
          resetsAt: open ? end : null,
          resetKnown: open && row.session_resets_at !== null,
        },
        week: {
          units: weekUnitsNow,
          ceiling: row.week_ceiling,
          usedPercent: weekShare ?? percent(weekUnitsNow, row.week_ceiling),
          measured: weekShare !== null,
          startedAt: week.since,
          resetsAt: week.resetsAt,
          resetKnown: week.resetsAt !== null,
        },
        hits: row.hits,
        lastHitAt: row.last_hit_at,
        lastHitWindow: row.last_hit_window,
        pausedUntil: row.paused_until !== null && row.paused_until > now ? row.paused_until : null,
        limit: latestLimit(row, now),
      };
    })
    .sort((left, right) => right.week.units - left.week.units);
}
