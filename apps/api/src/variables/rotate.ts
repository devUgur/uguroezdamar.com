import type { Env } from "../env.ts";
import { emptyStep, type RotationStep } from "../keystore/rotate.ts";
import { reseal, vaultKey, type VaultKey } from "./crypto.ts";

/**
 * The vault's part of a rotation of PROVIDER_KEYS_SECRET (ADR 0076): values and their kept versions, across tenants,
 * a page per call so that one request stays within the database's limits. A value is opened only to be sealed again
 * in the same breath; nothing leaves this function but counts.
 */
export const ROTATION_PAGE = 150;

interface SealedRow {
  id: string;
  tenant_id: string;
  owner_kind: string;
  owner_id: string;
  name: string;
  stage: string;
  ciphertext: string;
  iv: string;
}

const SOURCES = {
  variables: "SELECT id, tenant_id, owner_kind, owner_id, name, stage, ciphertext, iv FROM variables WHERE id > ? ORDER BY id LIMIT ?",
  // A version is bound to what its variable is bound to.
  variable_versions:
    "SELECT v.id, v.tenant_id, p.owner_kind, p.owner_id, p.name, p.stage, v.ciphertext, v.iv FROM variable_versions v JOIN variables p ON p.id = v.variable_id AND p.tenant_id = v.tenant_id WHERE v.id > ? ORDER BY v.id LIMIT ?",
} as const;

export async function resealVault(env: Env, part: keyof typeof SOURCES, options: { apply: boolean; cursor?: string | null; limit?: number }): Promise<RotationStep> {
  const limit = options.limit ?? ROTATION_PAGE;
  const step = emptyStep(part);
  const { results } = await env.DB.prepare(`/* tenant:platform */ ${SOURCES[part]}`).bind(options.cursor ?? "", limit).all<SealedRow>();
  const keys = new Map<string, VaultKey>();
  const updates = [];
  for (const row of results) {
    let key = keys.get(row.tenant_id);
    if (!key) keys.set(row.tenant_id, (key = await vaultKey(env, row.tenant_id)));
    const found = await reseal(key, { tenantId: row.tenant_id, ownerKind: row.owner_kind, ownerId: row.owner_id, name: row.name, stage: row.stage }, row);
    if (found.state === "current") step.current += 1;
    else if (found.state === "unreadable") step.unreadable += 1;
    else {
      step.previous += 1;
      if (!options.apply || !found.sealed) continue;
      // The old ciphertext in the condition: a value that was set anew meanwhile is left as it is.
      updates.push(env.DB.prepare(`/* tenant:platform */ UPDATE ${part} SET ciphertext = ?, iv = ? WHERE id = ? AND tenant_id = ? AND ciphertext = ?`).bind(found.sealed.ciphertext, found.sealed.iv, row.id, row.tenant_id, row.ciphertext));
      step.moved += 1;
    }
  }
  if (updates.length) await env.DB.batch(updates);
  step.next = results.length === limit ? (results.at(-1)?.id ?? null) : null;
  return step;
}
