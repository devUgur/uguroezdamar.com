/** Where a provider's key comes from (agent API, ADR 0033). */
export type KeySource = "tenant" | "environment" | "builtin" | "none";

export interface ProviderModel {
  id: string;
  label: string;
  note?: string;
  /** List prices; null when unknown. */
  inputUsdPerM: number | null;
  outputUsdPerM: number | null;
  cacheReadUsdPerM?: number | null;
  /** Share of the list price outside of peak hours. */
  offPeakFactor?: number | null;
  /** Listed by the provider for this key, not part of the curated list. */
  discovered?: boolean;
}

export interface Provider {
  id: string;
  label: string;
  shortLabel: string;
  kind: "openai-compatible" | "anthropic" | "workers-ai";
  description: string | null;
  keyUrl: string | null;
  available: boolean;
  keySource: KeySource;
  trainsOnData: boolean;
  paid: boolean;
  custom: boolean;
  canDiscover: boolean;
  models: ProviderModel[];
}

export interface ModelDefault {
  alias: string;
  provider: string;
  model: string;
}

export type CoderTier = "small" | "standard" | "large";

/** A coding CLI of the owner's machines with what it can be told to use per class of ticket (agent API, ADR 0056). */
export interface CoderEntry {
  id: string;
  label: string;
  options: { id: string; label: string; note?: string }[];
  /** Null: the CLI has nothing to choose. */
  tiers: Record<CoderTier, { builtin: string; chosen: string | null }> | null;
}

export interface Catalog {
  providers: Provider[];
  /** Missing from an API before the CLIs had a choice. */
  coders?: CoderEntry[];
  aliases: Record<string, { provider: string; model: string }[]>;
  defaults: ModelDefault[];
  agentAliases: Record<string, string>;
  keyStore: boolean;
}

/** A stored key as the portal sees it: never the key, only its last four characters. */
export interface Credential {
  providerId: string;
  label: string | null;
  baseUrl: string | null;
  trainsOnData: boolean | null;
  keyHint: string;
  models: string[] | null;
  verifiedAt: number | null;
  lastError: string | null;
  createdBy: string | null;
  updatedAt: number;
}

/** What a provider and its models were used for in the last 30 days, and what the provider says is left. */
export interface ProviderUse {
  costUsd: number;
  calls: number;
  models: Record<string, { costUsd: number; calls: number }>;
  balance: { amount: number; currency: string } | null;
  blocked: boolean;
}

export interface ModelSettings {
  use: Record<string, ProviderUse>;
  catalog: Catalog | null;
  credentials: Credential[];
  canManage: boolean;
  error: string | null;
}
