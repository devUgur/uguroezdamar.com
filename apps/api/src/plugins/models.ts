import { secret, type Env } from "../env.ts";
import { DEFAULT_MODEL_CONFIG } from "../models/config.ts";
import { listCredentials } from "../models/credentials.ts";
import { verifyProvider } from "../models/verify.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { PLUGIN_CONTRACT, type Connection, type Plugin } from "./contract.ts";

const MANAGE = "/settings/models";

/** Model providers (ADR 0033): the tenant's own keys in `provider_credentials`, and what the host of the platform provides. */
export const modelProviders: Plugin = {
  id: "model",
  label: "Modellanbieter",
  contract: PLUGIN_CONTRACT,
  text: "Sprachmodelle über die API eines Anbieters, mit deinem Schlüssel oder von der Plattform gestellt.",
  capabilities: ["model.chat"],
  fields: [
    { name: "apiKey", label: "API-Schlüssel", secret: true },
    { name: "baseUrl", label: "Adresse (nur eigene Anbieter)", secret: false },
  ],
  rights: [],
  cost: { kind: "ledger", text: "Jeder Aufruf steht mit Tokens und Preis im Verbrauch." },
  manage: MANAGE,

  /** Read from the table and the host's variables only: no key is decrypted and no provider is asked. */
  async connections(env, tenantId) {
    const stored = await listCredentials(env, tenantId);
    const base = { plugin: "model", capabilities: ["model.chat" as const], projectId: null, manage: MANAGE };
    const out: Connection[] = [];
    for (const credential of stored) {
      const provider = DEFAULT_MODEL_CONFIG.providers[credential.providerId];
      if (provider?.enabledVar && secret(env, provider.enabledVar) !== "true") continue;
      const label = provider?.label ?? credential.label ?? credential.providerId;
      const failed = credential.lastError;
      out.push({
        ...base,
        id: `model:${credential.providerId}`,
        key: credential.providerId,
        label,
        owner: "account",
        state: failed ? "error" : credential.verifiedAt ? "ok" : "unknown",
        reason: failed ? `${label} hat den Schlüssel zuletzt abgelehnt: ${failed}` : credential.verifiedAt ? null : "Der Schlüssel wurde noch nicht geprüft.",
        checkedAt: credential.verifiedAt,
        detail: credential.label && credential.label !== label ? `Dein Schlüssel · ${credential.label}` : "Dein Schlüssel",
      });
    }
    const own = new Set(stored.map((credential) => credential.providerId));
    for (const [id, provider] of Object.entries(DEFAULT_MODEL_CONFIG.providers)) {
      if (own.has(id) || (provider.enabledVar && secret(env, provider.enabledVar) !== "true")) continue;
      const builtin = provider.kind === "workers-ai" || !provider.apiKeySecret;
      // The owner's Worker secrets are the owner's bill: other tenants never use them (models/router.ts, keySource).
      const hosted = !builtin && tenantId === OWNER_TENANT && Boolean(provider.apiKeySecret && secret(env, provider.apiKeySecret));
      if (!builtin && !hosted) continue;
      out.push({ ...base, id: `model:${id}`, key: id, label: provider.label, owner: "platform", state: "ok", reason: null, checkedAt: null, detail: builtin ? "Von der Plattform gestellt, ohne Schlüssel" : "Schlüssel der Plattform" });
    }
    return out;
  },

  async check(env, tenantId, connection) {
    // Writes models and the error to the row itself (models/verify.ts); a provider of the platform has nothing to store.
    await verifyProvider(env, tenantId, connection.key);
  },
};
