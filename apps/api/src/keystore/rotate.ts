import type { Env } from "../env.ts";
import { resealSecret } from "../models/credentials.ts";

/**
 * Rotation of PROVIDER_KEYS_SECRET (ADR 0076). While PROVIDER_KEYS_SECRET_PREVIOUS is set, everything sealed under
 * the old secret is still read; this walks every sealed value of the platform and seals those again under the new
 * one. When no part reports a value under the previous secret any more, that secret can go.
 *
 * The vault's two tables are walked by the vault itself (variables/rotate.ts): no other module queries them.
 */
export const VAULT_PARTS = ["variables", "variable_versions"] as const;
export const PLATFORM_PARTS = ["provider_credentials", "github_app", "github_user_tokens", "tool_servers", "push_keys"] as const;
export const PARTS = [...PLATFORM_PARTS, ...VAULT_PARTS] as const;
export type Part = (typeof PARTS)[number];
export type PlatformPart = (typeof PLATFORM_PARTS)[number];

/** What one call found in one part. Counts of values, never a value. */
export interface RotationStep {
  part: Part;
  /** Sealed under the current secret. */
  current: number;
  /** Sealed under the previous secret: still to do without `apply`, done with it. */
  previous: number;
  /** Of those, sealed again in this call. */
  moved: number;
  /** Opened by neither secret: lost, or sealed under one that is no longer known. */
  unreadable: number;
  /** Where the next call of this part goes on; null when the part is through. */
  next: string | null;
}

export const emptyStep = (part: Part): RotationStep => ({ part, current: 0, previous: 0, moved: 0, unreadable: 0, next: null });

interface Field {
  ciphertext: string;
  iv: string;
  /** The second half of what the value is bound to (credentials.ts: `${tenantId}:${providerId}`). */
  scope: (row: Record<string, unknown>) => string;
}

interface Walk {
  /** Keys of the row, for the update. */
  keys: readonly string[];
  /** The tenant a value is bound to: a column, or a fixed scope for what belongs to the platform itself. */
  tenant: { column: string } | { fixed: string };
  fields: readonly Field[];
}

/** Where sealed values lie outside the vault, and what each is bound to. A new sealed column must be listed here. */
export const WALKS: Record<PlatformPart, Walk> = {
  provider_credentials: { keys: ["tenant_id", "provider_id"], tenant: { column: "tenant_id" }, fields: [{ ciphertext: "ciphertext", iv: "iv", scope: (row) => String(row.provider_id) }] },
  github_app: {
    keys: ["id"],
    tenant: { fixed: "platform" },
    fields: [
      { ciphertext: "private_key", iv: "private_key_iv", scope: () => "github-app:private-key" },
      { ciphertext: "webhook_secret", iv: "webhook_secret_iv", scope: () => "github-app:webhook-secret" },
      { ciphertext: "client_secret", iv: "client_secret_iv", scope: () => "github-app:client-secret" },
    ],
  },
  github_user_tokens: {
    keys: ["tenant_id"],
    tenant: { column: "tenant_id" },
    fields: [
      { ciphertext: "access_token", iv: "access_token_iv", scope: () => "github-user:access" },
      { ciphertext: "refresh_token", iv: "refresh_token_iv", scope: () => "github-user:refresh" },
    ],
  },
  tool_servers: { keys: ["id"], tenant: { column: "tenant_id" }, fields: [{ ciphertext: "token_ciphertext", iv: "token_iv", scope: (row) => `tool-server:${String(row.id)}` }] },
  push_keys: { keys: ["id"], tenant: { fixed: "platform" }, fields: [{ ciphertext: "private_ciphertext", iv: "private_iv", scope: (row) => String(row.id) }] },
};

/** One part outside the vault, whole: these tables hold a handful of rows per tenant. */
export async function resealPart(env: Env, part: PlatformPart, apply: boolean): Promise<RotationStep> {
  const walk = WALKS[part];
  const step = emptyStep(part);
  const columns = [...new Set([...walk.keys, ...("column" in walk.tenant ? [walk.tenant.column] : []), ...walk.fields.flatMap((field) => [field.ciphertext, field.iv])])];
  const { results } = await env.DB.prepare(`/* tenant:platform */ SELECT ${columns.join(", ")} FROM ${part}`).all<Record<string, unknown>>();
  for (const row of results) {
    const tenantId = "column" in walk.tenant ? String(row[walk.tenant.column]) : walk.tenant.fixed;
    for (const field of walk.fields) {
      const ciphertext = row[field.ciphertext];
      const iv = row[field.iv];
      // An optional value that was never set (a tool server without a token).
      if (typeof ciphertext !== "string" || typeof iv !== "string" || !ciphertext) continue;
      const found = await resealSecret(env, tenantId, field.scope(row), { ciphertext, iv });
      if (found.state === "current") step.current += 1;
      else if (found.state === "unreadable") step.unreadable += 1;
      else {
        step.previous += 1;
        if (!apply || !found.sealed) continue;
        // The old ciphertext in the condition: a value that was set anew meanwhile is left as it is.
        await env.DB.prepare(`/* tenant:platform */ UPDATE ${part} SET ${field.ciphertext} = ?, ${field.iv} = ? WHERE ${walk.keys.map((key) => `${key} = ?`).join(" AND ")} AND ${field.ciphertext} = ?`)
          .bind(found.sealed.ciphertext, found.sealed.iv, ...walk.keys.map((key) => row[key]), ciphertext)
          .run();
        step.moved += 1;
      }
    }
  }
  return step;
}
