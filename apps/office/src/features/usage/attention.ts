import { percent, usd } from "@/src/lib/format";
import { WINDOW, type InfraUsage } from "@/src/ui/quota/types";
import type { ProviderAccount, WorkLimits } from "./types";

export interface Attention {
  key: string;
  tone: "warn" | "info";
  text: string;
  href?: string;
}

const PLAN_AGE_MS = 14 * 86_400_000;

/** What the owner should look at, most urgent first; empty when everything is fine. */
export function limitsAttention(limits: WorkLimits | null): Attention[] {
  if (!limits) return [];
  const found: Attention[] = [];
  const daily = limits.tenant.dailyUsd ?? limits.defaults.tenant.dailyUsd;
  if (daily > 0 && limits.today.spentUsd >= 0.8 * daily) {
    found.push({ key: "tenant", tone: "warn", text: `Tagesbudget zu ${percent(limits.today.spentUsd, daily)} verbraucht (${usd(limits.today.spentUsd)} von ${usd(daily)}).`, href: "/settings/usage/limits" });
  }
  for (const agent of limits.agents ?? []) {
    if (agent.warning) found.push({ key: `agent:${agent.agentId}`, tone: "warn", text: `${agent.agent}: Tagesbudget zu ${percent(agent.spentUsd, agent.budgetUsd)} verbraucht (${usd(agent.spentUsd)} von ${usd(agent.budgetUsd)}).`, href: "/settings/usage/limits" });
  }
  return found;
}

export function accountsAttention(accounts: ProviderAccount[]): Attention[] {
  return accounts.flatMap(({ providerId, account, error }): Attention[] => {
    if (error) return [{ key: `account:${providerId}`, tone: "info", text: `${providerId}: Guthaben nicht lesbar (${error}).`, href: "/settings/models" }];
    if (account && !account.usable) return [{ key: `account:${providerId}`, tone: "warn", text: `${providerId}: Guthaben aufgebraucht, Aufrufe werden abgelehnt.`, href: "/settings/models" }];
    return [];
  });
}

export function infraAttention(infra: InfraUsage | null, now: number): Attention[] {
  if (!infra?.available) return [];
  const found: Attention[] = infra.quotas
    .filter((quota) => quota.warn)
    .map((quota) => ({ key: `quota:${quota.key}`, tone: "warn", text: `${quota.service}: ${quota.label} zu ${percent(quota.used, quota.limit)} der Menge ${WINDOW[quota.window]}.`, href: "/settings/usage/infrastructure" }));
  if (!infra.plan?.syncedAt) found.push({ key: "plan", tone: "warn", text: "Der Cloudflare-Plan wurde noch nie abgeglichen: Die Grenzen unten sind die des kostenlosen Plans (pnpm ugur cf sync --apply).", href: "/settings/usage/infrastructure" });
  else if (now - infra.plan.syncedAt > PLAN_AGE_MS) found.push({ key: "plan", tone: "info", text: "Der Cloudflare-Plan wurde länger nicht abgeglichen (pnpm ugur cf sync --apply).", href: "/settings/usage/infrastructure" });
  return found;
}
