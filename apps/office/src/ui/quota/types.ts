/** GET /api/usage/infra (apps/api/src/usage/infra.ts): the host's use of the billing period against its plan. */
export interface QuotaState {
  key: string;
  service: string;
  label: string;
  unit: "count" | "bytes" | "gbs" | "cpuMs";
  source: string;
  window: "day" | "month" | "total";
  limit: number;
  used: number;
  today: number;
  share: number;
  warn: boolean;
  projected: number | null;
  overUsd: number;
  over: { usd: number; per: number } | null;
  perDay: number[];
  parts: { label: string; used: number }[];
}

export interface InfraUsage {
  available: boolean;
  reason?: string;
  plan: { plan: "free" | "paid"; label: string; usdPerMonth: number; syncedAt: number | null } | null;
  period: { from: string; to: string; elapsedShare: number } | null;
  days: string[];
  quotas: QuotaState[];
  queries: { sql: string; count: number; rowsRead: number; rowsWritten: number }[];
  costUsd: number;
}

export const WINDOW: Record<QuotaState["window"], string> = { day: "am Tag", month: "im Monat", total: "gesamt" };

/** An answer of the API before ADR 0053 has no quotas; it counts as not available. */
export function readable(infra: InfraUsage | null): InfraUsage | null {
  return infra && Array.isArray(infra.quotas) ? infra : null;
}
