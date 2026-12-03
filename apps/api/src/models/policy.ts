import type { Env } from "../env.ts";
import { TALK_ALIAS } from "./config.ts";

/**
 * How a tenant wants its models chosen (ADR 0066). One setting for all roles; a thread's pinned model and an
 * employee's own model stay explicit choices on top of it.
 *
 * - manual: today's order: the role's choice in the portal, then the built-in chain.
 * - auto: every usable model is a candidate; quality, speed, cost and learned reliability decide the order.
 * - free: like auto, but only models that cost nothing; paid ones only when paidFallback allows it and every free
 *   one failed.
 */
export const ROUTING_MODES = ["manual", "auto", "free"] as const;
export type RoutingMode = (typeof ROUTING_MODES)[number];
export const PRIORITIES = ["balanced", "quality", "speed", "cost"] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface RoutingPolicy {
  mode: RoutingMode;
  /** Shifts the weights of every role toward one goal. */
  priority: Priority;
  /** Free mode: may a paid model answer once every free one failed? */
  paidFallback: boolean;
  /** Most models one step may try before it gives up (each try is a request to a provider). */
  maxAttempts: number;
  /** Thompson sampling: sometimes try a less proven model, so new ones get a chance and the estimates stay fresh. */
  explore: boolean;
  updatedBy: string | null;
  updatedAt: number | null;
}

export const DEFAULT_POLICY: RoutingPolicy = { mode: "manual", priority: "balanced", paidFallback: false, maxAttempts: 6, explore: true, updatedBy: null, updatedAt: null };
export const MAX_ATTEMPTS_RANGE = { min: 1, max: 12 } as const;

/** What a role needs from a model: weights of quality, speed and cost (summing to 1), a quality floor and its thinking effort. */
export interface AliasProfile {
  quality: number;
  speed: number;
  cost: number;
  /** Below it a model only fills in after the others. */
  minQuality: number;
  effort: "low" | "medium" | "high";
  /** Prefer models trained for code. */
  coding?: boolean;
}

export const ALIAS_PROFILES: Record<string, AliasProfile> = {
  // Planning decides everything after it (ADR 0058): quality first, time matters little.
  "planner-strong": { quality: 0.75, speed: 0.1, cost: 0.15, minQuality: 0.8, effort: "high" },
  "chef-smart": { quality: 0.6, speed: 0.2, cost: 0.2, minQuality: 0.72, effort: "medium" },
  coder: { quality: 0.65, speed: 0.15, cost: 0.2, minQuality: 0.72, effort: "medium", coding: true },
  // The first answer of a conversation: someone is waiting for it.
  [TALK_ALIAS]: { quality: 0.3, speed: 0.5, cost: 0.2, minQuality: 0.5, effort: "low" },
  "worker-cheap": { quality: 0.25, speed: 0.35, cost: 0.4, minQuality: 0.4, effort: "low" },
};

const FALLBACK_PROFILE: AliasProfile = { quality: 0.5, speed: 0.25, cost: 0.25, minQuality: 0.6, effort: "medium" };

/** A ticket's class raises or lowers the floor (ADR 0043): T4 wants the best, T0 takes what is fast. */
const TIER_FLOOR: Record<string, number> = { T0: -0.2, T1: -0.1, T2: 0, T3: 0.05, T4: 0.1 };

/** The profile of a role under the tenant's priority and the ticket's class. */
export function profileFor(alias: string, priority: Priority, tier?: string | null): AliasProfile {
  const base = ALIAS_PROFILES[alias] ?? FALLBACK_PROFILE;
  const shift = 0.2;
  const raw = {
    quality: base.quality + (priority === "quality" ? shift : 0),
    speed: base.speed + (priority === "speed" ? shift : 0),
    cost: base.cost + (priority === "cost" ? shift : 0),
  };
  const sum = raw.quality + raw.speed + raw.cost;
  const floor = Math.min(0.95, Math.max(0.2, base.minQuality + (tier ? (TIER_FLOOR[tier] ?? 0) : 0) + (priority === "quality" ? 0.05 : 0)));
  return { ...base, quality: raw.quality / sum, speed: raw.speed / sum, cost: raw.cost / sum, minQuality: floor };
}

interface PolicyRow {
  mode: string;
  priority: string;
  paid_fallback: number;
  max_attempts: number;
  explore: number;
  updated_by: string | null;
  updated_at: number | null;
}

export async function loadRoutingPolicy(env: Env, tenantId: string): Promise<RoutingPolicy> {
  const row = await env.DB.prepare("SELECT mode, priority, paid_fallback, max_attempts, explore, updated_by, updated_at FROM tenant_routing WHERE tenant_id = ?")
    .bind(tenantId)
    .first<PolicyRow>();
  if (!row) return { ...DEFAULT_POLICY };
  return {
    mode: (ROUTING_MODES as readonly string[]).includes(row.mode) ? (row.mode as RoutingMode) : DEFAULT_POLICY.mode,
    priority: (PRIORITIES as readonly string[]).includes(row.priority) ? (row.priority as Priority) : DEFAULT_POLICY.priority,
    paidFallback: Number(row.paid_fallback) === 1,
    maxAttempts: clampAttempts(Number(row.max_attempts)),
    explore: Number(row.explore) !== 0,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at === null ? null : Number(row.updated_at),
  };
}

function clampAttempts(value: number): number {
  return Number.isFinite(value) ? Math.min(MAX_ATTEMPTS_RANGE.max, Math.max(MAX_ATTEMPTS_RANGE.min, Math.round(value))) : DEFAULT_POLICY.maxAttempts;
}

export type PolicyInput = Partial<Pick<RoutingPolicy, "mode" | "priority" | "paidFallback" | "maxAttempts" | "explore">>;

/** Checks the input against the current policy; a field left out keeps its value. Returns the error text or the policy. */
export function validatePolicy(current: RoutingPolicy, input: PolicyInput): RoutingPolicy | string {
  if (input.mode !== undefined && !(ROUTING_MODES as readonly string[]).includes(input.mode)) return "Modus: manual, auto oder free.";
  if (input.priority !== undefined && !(PRIORITIES as readonly string[]).includes(input.priority)) return "Vorrang: balanced, quality, speed oder cost.";
  if (input.maxAttempts !== undefined && (typeof input.maxAttempts !== "number" || !Number.isFinite(input.maxAttempts))) return "Versuche: eine Zahl von 1 bis 12.";
  return {
    ...current,
    mode: input.mode ?? current.mode,
    priority: input.priority ?? current.priority,
    paidFallback: input.paidFallback === undefined ? current.paidFallback : input.paidFallback === true,
    maxAttempts: input.maxAttempts === undefined ? current.maxAttempts : clampAttempts(input.maxAttempts),
    explore: input.explore === undefined ? current.explore : input.explore !== false,
  };
}

export async function saveRoutingPolicy(env: Env, tenantId: string, actor: string, policy: RoutingPolicy): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO tenant_routing (tenant_id, mode, priority, paid_fallback, max_attempts, explore, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id) DO UPDATE SET mode = excluded.mode, priority = excluded.priority, paid_fallback = excluded.paid_fallback,
       max_attempts = excluded.max_attempts, explore = excluded.explore, updated_by = excluded.updated_by, updated_at = unixepoch()`,
  )
    .bind(tenantId, policy.mode, policy.priority, policy.paidFallback ? 1 : 0, policy.maxAttempts, policy.explore ? 1 : 0, actor)
    .run();
}
