import type { Env } from "../env.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import type { InfraReading } from "../platform/ports.ts";
import { billingPeriod, parsePlan, PLAN_KEY, quotaStates, type HostPlan, type QuotaState } from "./quotas.ts";

/**
 * Infrastructure usage of the billing period against what the plan includes (docs/operations/cloudflare-usage.md). The
 * host delivers numbers through `INFRA_USAGE`, the CLI stores the account's plan, the catalog in quotas.ts knows the
 * limits; this module only puts the three together. Account-wide, so only the owner sees it.
 */
export interface InfraUsageView {
  available: boolean;
  reason?: string;
  plan: Pick<HostPlan, "plan" | "label" | "usdPerMonth" | "syncedAt"> | null;
  period: { from: string; to: string; elapsedShare: number } | null;
  days: string[];
  quotas: QuotaState[];
  queries: InfraReading["queries"];
  /** Fixed price plus everything above the included amounts so far. */
  costUsd: number;
}

const none = (reason: string, plan: InfraUsageView["plan"] = null): InfraUsageView => ({ available: false, reason, plan, period: null, days: [], quotas: [], queries: [], costUsd: 0 });

export async function hostPlan(env: Env): Promise<HostPlan> {
  return parsePlan(await env.CONFIG.get<unknown>(PLAN_KEY, "json").catch(() => null));
}

export async function infraUsage(env: Env, tenantId: string, now: number = Date.now()): Promise<InfraUsageView> {
  if (tenantId !== OWNER_TENANT) return none("Nur für den Owner.");
  const stored = await hostPlan(env);
  const plan = { plan: stored.plan, label: stored.label, usdPerMonth: stored.usdPerMonth, syncedAt: stored.syncedAt };
  if (!env.INFRA_USAGE) return none("Kein Analytics-Token eingerichtet (CF_ANALYTICS_TOKEN).", plan);
  try {
    const period = billingPeriod(stored, now);
    const reading = await env.INFRA_USAGE.read(period.from, stored.databases ?? {});
    const { days, quotas } = quotaStates(stored, reading, now);
    return { available: true, plan, period, days, quotas, queries: reading.queries, costUsd: stored.usdPerMonth + quotas.reduce((sum, quota) => sum + quota.overUsd, 0) };
  } catch (error) {
    console.error("infra usage failed", error);
    return none("Die Verbrauchsdaten sind gerade nicht abrufbar.", plan);
  }
}
