import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import type { Catalog, Credential, ModelHealth, ModelSettings, ProviderUse } from "./types";

interface Account {
  providerId: string;
  account: { usable: boolean; currency: string; balance: number | null } | null;
}

/** Use per provider and model; the settings also work without it. */
async function loadUse(email: string): Promise<Record<string, ProviderUse>> {
  const [summary, accounts] = await Promise.all([
    agentsApi<{ byModel: { key: string | null; costUsd: number; calls: number }[] }>("/api/usage/summary", email, { quiet: true }).catch(() => null),
    agentsApi<Account[]>("/api/providers/accounts", email, { quiet: true }).catch(() => [] as Account[]),
  ]);
  const use: Record<string, ProviderUse> = {};
  const of = (id: string) => (use[id] ??= { costUsd: 0, calls: 0, models: {}, balance: null, blocked: false });
  for (const { key, costUsd, calls } of summary?.byModel ?? []) {
    const slash = key?.indexOf("/") ?? -1;
    if (!key || slash < 1) continue;
    const provider = of(key.slice(0, slash));
    provider.costUsd += costUsd;
    provider.calls += calls;
    provider.models[key.slice(slash + 1)] = { costUsd, calls };
  }
  for (const { providerId, account } of accounts) {
    if (!account) continue;
    const provider = of(providerId);
    provider.balance = account.balance === null ? null : { amount: account.balance, currency: account.currency };
    provider.blocked = !account.usable;
  }
  return use;
}

/** Catalog and stored keys (metadata only). Errors go to the page. */
export async function getModelSettings(): Promise<ModelSettings> {
  const { email, canManage } = await requireSession("/settings/models");
  try {
    const [catalog, stored, use, health] = await Promise.all([
      agentsApi<Catalog>("/api/models", email),
      agentsApi<{ keyStore: boolean; credentials: Credential[] }>("/api/providers/credentials", email),
      loadUse(email),
      // An API from before ADR 0066 has no health; the page then shows the settings without it.
      agentsApi<ModelHealth>("/api/models/health", email, { quiet: true }).catch(() => null),
    ]);
    return { catalog: { ...catalog, defaults: catalog.defaults ?? [], keyStore: catalog.keyStore ?? stored.keyStore }, credentials: stored.credentials, use, health, canManage, error: null };
  } catch (error) {
    return { catalog: null, credentials: [], use: {}, health: null, canManage, error: reason(error) };
  }
}
