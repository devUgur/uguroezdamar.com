import type { Usage } from "./port.ts";

/**
 * What a model call costs. Pure functions over a price list, so the router, the ledger and the tests count the same
 * way. Cached input has its own price: agents resend the whole conversation on every step, and with most providers
 * nine tenths of it come from the prompt cache at a fraction of the input price.
 */
export interface ModelPrice {
  /** USD per million tokens. */
  inputUsdPerM: number;
  outputUsdPerM: number;
  /** Input served from the provider's prompt cache. Missing: full input price, so an unknown discount never hides cost. */
  cacheReadUsdPerM?: number;
  /** Input written to the prompt cache (Anthropic). Missing: full input price. */
  cacheWriteUsdPerM?: number;
  /** Cheaper hours; the prices above are then the peak prices. */
  offPeak?: OffPeak;
  /** Prompts above this size pay every price times the factor. */
  longContext?: { aboveTokens: number; factor: number };
}

export interface OffPeak {
  factor: number;
  /** Peak hours in UTC, start inclusive and end exclusive, Monday to Friday. Public holidays are not known: counted as peak. */
  peakUtc: readonly (readonly [number, number])[];
}

export type PriceTier = "standard" | "peak" | "offpeak";

export interface EffectivePrice {
  inputUsdPerM: number;
  outputUsdPerM: number;
  cacheReadUsdPerM: number;
  cacheWriteUsdPerM: number;
  tier: PriceTier;
}

function isPeak(offPeak: OffPeak, at: Date): boolean {
  const weekday = at.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  const hour = at.getUTCHours();
  return offPeak.peakUtc.some(([from, to]) => hour >= from && hour < to);
}

/** The prices that apply to one call: its hour and its prompt size decide. */
export function effectivePrice(price: ModelPrice, inputTokens: number, at: Date = new Date()): EffectivePrice {
  const tier: PriceTier = price.offPeak ? (isPeak(price.offPeak, at) ? "peak" : "offpeak") : "standard";
  const time = price.offPeak && tier === "offpeak" ? price.offPeak.factor : 1;
  const size = price.longContext && inputTokens > price.longContext.aboveTokens ? price.longContext.factor : 1;
  // Floating point would otherwise leave digits like 0.6600000000000001 in the ledger.
  const scaled = (usd: number) => Number((usd * time * size).toPrecision(12));
  return {
    inputUsdPerM: scaled(price.inputUsdPerM),
    outputUsdPerM: scaled(price.outputUsdPerM),
    cacheReadUsdPerM: scaled(price.cacheReadUsdPerM ?? price.inputUsdPerM),
    cacheWriteUsdPerM: scaled(price.cacheWriteUsdPerM ?? price.inputUsdPerM),
    tier,
  };
}

/** Cost of a call, and what it would have cost without the cache (to show what the cache saves). */
export function costOf(usage: Usage, price: EffectivePrice): { costUsd: number; uncachedUsd: number } {
  const read = Math.min(usage.cacheReadTokens ?? 0, usage.inputTokens);
  const write = Math.min(usage.cacheWriteTokens ?? 0, usage.inputTokens - read);
  const fresh = usage.inputTokens - read - write;
  const output = usage.outputTokens * price.outputUsdPerM;
  return {
    costUsd: (fresh * price.inputUsdPerM + read * price.cacheReadUsdPerM + write * price.cacheWriteUsdPerM + output) / 1_000_000,
    uncachedUsd: (usage.inputTokens * price.inputUsdPerM + output) / 1_000_000,
  };
}

/**
 * The provider's own bill for a call, where it sent one: the price list is then only an estimate, and for a model
 * without a listed price a deliberately high one (07.12.2026: 22 $ booked for calls OpenRouter billed a fraction of,
 * and the daily budget stopped three agents).
 */
export function billedCost(usage: Usage, listed: { costUsd: number; uncachedUsd: number }): { costUsd: number; uncachedUsd: number; reported: boolean } {
  const reported = usage.reportedCostUsd;
  if (reported === undefined || !Number.isFinite(reported) || reported < 0) return { ...listed, reported: false };
  // What the call would have cost without the cache is not on the bill.
  return { costUsd: reported, uncachedUsd: reported, reported: true };
}

/** Adds the tokens of a discarded attempt to the answer that counted: the provider bills both. */
export function addUsage(usage: Usage, other: Usage | undefined): Usage {
  if (!other) return usage;
  return {
    inputTokens: usage.inputTokens + other.inputTokens,
    outputTokens: usage.outputTokens + other.outputTokens,
    cacheReadTokens: (usage.cacheReadTokens ?? 0) + (other.cacheReadTokens ?? 0),
    cacheWriteTokens: (usage.cacheWriteTokens ?? 0) + (other.cacheWriteTokens ?? 0),
    // Only when both attempts carry the provider's bill is their sum one; a missing part would hide cost.
    ...(usage.reportedCostUsd !== undefined && other.reportedCostUsd !== undefined ? { reportedCostUsd: usage.reportedCostUsd + other.reportedCostUsd } : {}),
  };
}
