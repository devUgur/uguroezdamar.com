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
  /** Costs nothing (free tier, ":free" model); missing from an API before ADR 0066. */
  free?: boolean;
  /** Estimated quality 0–1 from the name. */
  quality?: number;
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
  /** Which models cost nothing: all, some (OpenRouter's ":free"), none. */
  free?: "all" | "some" | "none";
  /** False: never chosen automatically (own GPUs). */
  autoRoute?: boolean;
  models: ProviderModel[];
}

export type RoutingMode = "manual" | "auto" | "free";
export type Priority = "balanced" | "quality" | "speed" | "cost";

/** How the tenant wants models chosen (agent API, ADR 0066). */
export interface RoutingPolicy {
  mode: RoutingMode;
  priority: Priority;
  paidFallback: boolean;
  maxAttempts: number;
  explore: boolean;
  updatedBy: string | null;
  updatedAt: number | null;
}

/** What the platform learned about one model; model "" is the provider as a whole. */
export interface HealthEntry {
  provider: string;
  providerLabel: string;
  model: string;
  free: boolean;
  calls: number;
  reliability: number;
  latencyMs: number | null;
  firstTokenMs: number | null;
  cooldownUntil: number | null;
  lastStatus: number | null;
  lastError: string | null;
  contextLimit: number | null;
  noTools: boolean;
  /** Estimate from the model's name, 0–1. Optional: an older API does not send it. */
  qualityPrior?: number;
  /** The estimate moved by the QA's verdicts on the model's work. */
  quality?: number;
  /** Verdicts behind it, decayed, in shares of steps. */
  judged?: { good: number; bad: number };
  updatedAt: number;
}

/** The order a role would try now. */
export interface PreviewEntry {
  alias: string;
  targets: { provider: string; model: string; score: number | null; note: string; free: boolean }[];
  skipped: number;
}

export interface ModelHealth {
  routing: RoutingPolicy;
  health: HealthEntry[];
  preview: PreviewEntry[];
}

export interface ModelDefault {
  alias: string;
  provider: string;
  model: string;
}

export type CoderTier = "small" | "standard" | "large";

/** A coding CLI of the owner's machines with what it can be told to use per class of ticket (agent API, ADR 0057). */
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
  /** Missing from an API before ADR 0066. */
  routing?: RoutingPolicy;
}

/** A stored key as the portal sees it: never the key, only its last four characters. */
export interface Credential {
  providerId: string;
  label: string | null;
  baseUrl: string | null;
  trainsOnData: boolean | null;
  keyHint: string;
  /** The owner said the key is on a free tier; null: as the provider is configured. */
  freeTier?: boolean | null;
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
  /** Null when the API cannot tell yet; the page works without it. */
  health: ModelHealth | null;
  catalog: Catalog | null;
  credentials: Credential[];
  canManage: boolean;
  error: string | null;
}
