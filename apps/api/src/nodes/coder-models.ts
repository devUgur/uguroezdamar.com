import type { Env } from "../env.ts";
import { CODER_LABELS, CODER_MODELS, CODER_TIERS, type CoderModelOption, type CoderTier, isNodeCoder, NODE_CODERS, type NodeCoder } from "./port.ts";

/**
 * Which model a coding CLI uses for each tier (ADR 0056). The built-in choice stands in CODER_MODELS; the owner may
 * replace it per CLI and tier. A choice is a row in tenant_model_defaults like a role's model, under an alias of its
 * own, so both kinds of default live in one table and neither reads the other's rows.
 */
const PREFIX = "cli-";
const alias = (coder: NodeCoder, tier: CoderTier) => `${PREFIX}${coder}-${tier}`;
const providerOf = (coder: NodeCoder) => `${PREFIX}${coder}`;

/** Whether a stored default belongs to a coding CLI and not to a role. */
export function isCoderDefault(entry: { alias: string }): boolean {
  return entry.alias.startsWith(PREFIX);
}

export interface CoderCatalogEntry {
  id: NodeCoder;
  label: string;
  options: readonly CoderModelOption[];
  /** Per tier what is built in and what the owner chose instead; null for a CLI without a choice. */
  tiers: Record<CoderTier, { builtin: string; chosen: string | null }> | null;
}

async function choices(env: Env, tenantId: string): Promise<Map<string, string>> {
  const { results } = await env.DB.prepare("SELECT alias, model FROM tenant_model_defaults WHERE tenant_id = ? AND alias LIKE 'cli-%'").bind(tenantId).all<{ alias: string; model: string }>();
  return new Map(results.map((row) => [row.alias, row.model]));
}

const offered = (coder: NodeCoder, model: string | undefined): model is string => Boolean(model) && CODER_MODELS[coder].options.some((option) => option.id === model);

/** The CLIs with their models and the tenant's choices, for the settings. */
export async function coderCatalog(env: Env, tenantId: string): Promise<CoderCatalogEntry[]> {
  const chosen = await choices(env, tenantId);
  return NODE_CODERS.map((coder) => {
    const { options, tiers } = CODER_MODELS[coder];
    return {
      id: coder,
      label: CODER_LABELS[coder],
      options,
      tiers: tiers
        ? (Object.fromEntries(CODER_TIERS.map((tier) => {
            const choice = chosen.get(alias(coder, tier));
            return [tier, { builtin: tiers[tier], chosen: offered(coder, choice) ? choice : null }];
          })) as Record<CoderTier, { builtin: string; chosen: string | null }>)
        : null,
    };
  });
}

/** The model a job names for this CLI and tier; undefined for a CLI without a choice. A choice no longer offered falls back. */
export async function coderModel(env: Env, tenantId: string, coder: NodeCoder, tier: CoderTier): Promise<string | undefined> {
  const builtin = CODER_MODELS[coder].tiers?.[tier];
  if (!builtin) return undefined;
  const row = await env.DB.prepare("SELECT model FROM tenant_model_defaults WHERE tenant_id = ? AND alias = ?").bind(tenantId, alias(coder, tier)).first<{ model: string }>();
  return offered(coder, row?.model) ? row.model : builtin;
}

export type CoderChoiceError = "unknown_coder" | "unknown_tier" | "no_choice" | "unknown_model";

/** Stores the owner's choice; `model` null returns to the built-in one. */
export async function setCoderModel(env: Env, tenantId: string, actor: string, input: { coder: unknown; tier: unknown; model: string | null }): Promise<CoderChoiceError | null> {
  if (!isNodeCoder(input.coder)) return "unknown_coder";
  if (!CODER_TIERS.includes(input.tier as CoderTier)) return "unknown_tier";
  const tier = input.tier as CoderTier;
  if (!CODER_MODELS[input.coder].tiers) return "no_choice";
  if (input.model === null) {
    await env.DB.prepare("DELETE FROM tenant_model_defaults WHERE tenant_id = ? AND alias = ?").bind(tenantId, alias(input.coder, tier)).run();
    return null;
  }
  if (!offered(input.coder, input.model)) return "unknown_model";
  await env.DB.prepare(
    `INSERT INTO tenant_model_defaults (tenant_id, alias, provider_id, model, updated_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, alias) DO UPDATE SET provider_id = excluded.provider_id, model = excluded.model, updated_by = excluded.updated_by, updated_at = unixepoch()`,
  ).bind(tenantId, alias(input.coder, tier), providerOf(input.coder), input.model, actor).run();
  return null;
}
