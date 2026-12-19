import type { Env } from "../env.ts";
import { secret } from "../env.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { DEFAULT_MODEL_CONFIG } from "./config.ts";
import { CredentialError, CUSTOM_PROVIDER, keyStoreConfigured, loadTenantKeys, recordVerification } from "./credentials.ts";
import { discoverCatalog } from "./discover.ts";

/** Lists the provider's models with the stored key (or the owner's Worker secret) and records the result. */
export async function verifyProvider(env: Env, tenantId: string, providerId: string): Promise<{ ok: boolean; models: string[] | null; lastError: string | null }> {
  const keys = await loadTenantKeys(env, tenantId);
  const tenantKey = keys.get(providerId);
  const provider = DEFAULT_MODEL_CONFIG.providers[providerId];
  const ownerKey = tenantId === OWNER_TENANT && provider?.apiKeySecret ? secret(env, provider.apiKeySecret) : undefined;
  const apiKey = tenantKey?.apiKey ?? ownerKey;
  const baseUrl = tenantKey?.baseUrl ?? provider?.baseUrl;
  const kind = provider?.kind === "anthropic" ? "anthropic" : "openai-compatible";
  if (!apiKey || !baseUrl || (!provider && !CUSTOM_PROVIDER.test(providerId))) {
    throw new CredentialError("Für diesen Anbieter ist kein Schlüssel hinterlegt.", 404);
  }
  try {
    const { models, facts } = await discoverCatalog({ kind, baseUrl, apiKey });
    if (tenantKey) await recordVerification(env, tenantId, providerId, { models, facts });
    return { ok: true, models, lastError: null };
  } catch (error) {
    // The provider's answer can quote the request; it never contains the key, but stays short anyway.
    const message = (error instanceof Error ? error.message : String(error)).replaceAll(apiKey, "…").slice(0, 300);
    if (tenantKey) await recordVerification(env, tenantId, providerId, { error: message });
    return { ok: false, models: null, lastError: message };
  }
}

/** A model list older than this is loaded again, so models a provider adds appear without anyone pressing a button. */
const REFRESH_AFTER_S = 24 * 60 * 60;
/** Per maintenance round: each refresh is one request to a provider. */
const PER_ROUND = 3;

/**
 * The platform grows with its providers (ADR 0066): every key's model list is reloaded once a day. New models join
 * the automatic modes at once, with an estimate from their name, and the learned stats take it from there.
 * A provider that refuses keeps its old list; the error stands with the key in the settings.
 */
export async function refreshModelLists(env: Env): Promise<number> {
  if (!keyStoreConfigured(env)) return 0;
  const { results } = await env.DB.prepare(
    `SELECT tenant_id, provider_id FROM provider_credentials
     WHERE verified_at IS NULL OR verified_at < unixepoch() - ? ORDER BY COALESCE(verified_at, 0) LIMIT ?`,
  )
    .bind(REFRESH_AFTER_S, PER_ROUND)
    .all<{ tenant_id: string; provider_id: string }>();
  let refreshed = 0;
  for (const row of results) {
    const provider = DEFAULT_MODEL_CONFIG.providers[row.provider_id];
    if (provider && provider.discoverModels !== true) continue;
    const result = await verifyProvider(env, row.tenant_id, row.provider_id).catch(() => null);
    if (result?.ok) refreshed += 1;
    // A failed refresh keeps its error; the time marks it checked, so the next round moves on to the next key.
    else await env.DB.prepare("UPDATE provider_credentials SET verified_at = unixepoch() WHERE tenant_id = ? AND provider_id = ?").bind(row.tenant_id, row.provider_id).run();
  }
  return refreshed;
}
