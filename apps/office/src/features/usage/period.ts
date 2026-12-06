import type { UsageQuery } from "./types";

/** The periods one click away; days are UTC, like the budgets. */
export const PERIODS = [
  { days: 1, label: "Heute" },
  { days: 7, label: "7 Tage" },
  { days: 30, label: "30 Tage" },
  { days: 90, label: "90 Tage" },
] as const;

export const DEFAULT_DAYS = 30;

/** First day of a period that ends today. */
export function startOf(days: number, now: number): string {
  return new Date(now - (days - 1) * 86_400_000).toISOString().slice(0, 10);
}

/** Which of the periods a query stands for; null for dates of one's own. */
export function periodOf(query: UsageQuery, now: number): number | null {
  if (query.to) return null;
  if (!query.from) return DEFAULT_DAYS;
  return PERIODS.find(({ days }) => startOf(days, now) === query.from)?.days ?? null;
}

/** The query with another period and the same filters. */
export function withPeriod(query: UsageQuery, days: number, now: number): string {
  const params = new URLSearchParams();
  for (const key of ["project", "agent", "provider", "model"] as const) if (query[key]) params.set(key, query[key]);
  params.set("from", startOf(days, now));
  return params.toString();
}

/** How many filters besides the period are set. */
export function filterCount(query: UsageQuery): number {
  // The project is the scope of the office, not a filter of this page.
  return [query.agent, query.provider, query.model].filter(Boolean).length;
}
