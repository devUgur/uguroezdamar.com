import type { Env } from "../env.ts";
import { DEFAULT_MODEL_CONFIG, DEFAULT_PAID_PRICE } from "../models/config.ts";
import { costOf, effectivePrice } from "../models/pricing.ts";
import { quotaUnits, recordQuotaMeasure, recordQuotaUse } from "../usage/coder-quota.ts";
import { recordModelCall } from "../usage/ledger.ts";
import { type CoderAccount, type CoderItem, DEFAULT_ACCOUNT_LABEL, type NodeCoder, safeAccounts } from "./port.ts";

/**
 * What a coding CLI on a machine uses, in the same ledger as the cloud's model calls (ADR 0057): every model turn the
 * CLI reports becomes a row, so runs, daily sums and the breakdown by model include the machines. A plan costs nothing
 * per token and is booked at zero; an API key is booked at the provider's list price.
 */

/** The ledger's provider of a CLI: the program, not the company, so plan and API of one company stay apart. */
export const CODER_PROVIDER: Record<NodeCoder, string> = { claude: "claude-code", codex: "codex", copilot: "copilot", zai: "zai-coding-plan", ollama: "ollama", lmstudio: "lmstudio", platform: "platform" };
/** The account of the platform's own models on a machine: no sign-in, no plan; the router books each call (model-gateway.ts). */
export const PLATFORM_ACCOUNT = { label: "Plattform-Modelle", mode: "api" } as const;
/** Whose price list an API key of this CLI is billed by. */
const API_PROVIDER: Partial<Record<NodeCoder, string>> = { claude: "anthropic" };

/** Who did a job on a machine: the CLI, the model the platform named and the account of its sign-in. */
export interface CoderWorker {
  coder: NodeCoder;
  model?: string;
  account?: Pick<CoderAccount, "label" | "mode">;
}

/** The account behind a CLI on a node, as its last heartbeat named it. An agent from before accounts runs on a plan. */
export async function coderAccount(env: Env, tenantId: string, nodeId: string, coder: NodeCoder): Promise<Pick<CoderAccount, "label" | "mode">> {
  if (coder === "platform") return PLATFORM_ACCOUNT;
  const row = await env.DB.prepare("SELECT capabilities_json FROM execution_nodes WHERE tenant_id = ? AND id = ?").bind(tenantId, nodeId).first<{ capabilities_json: string | null }>();
  let accounts: CoderAccount[] = [];
  try {
    accounts = safeAccounts((JSON.parse(row?.capabilities_json ?? "null") as { accounts?: unknown } | null)?.accounts);
  } catch {
    // Unreadable capabilities name no account.
  }
  const found = accounts.find((account) => account.coder === coder);
  return found ? { label: found.label, mode: found.mode } : { label: DEFAULT_ACCOUNT_LABEL, mode: "subscription" };
}

/**
 * The plan's report about its limit (ADR 0061, R1): a measurement of the account's quota. An API key has no plan, and
 * its rate limits are the machine's own (coder-pause.ts), so its reports are not kept.
 */
export async function recordCoderLimit(env: Env, tenantId: string, worker: CoderWorker, item: Extract<CoderItem, { kind: "limit" }>): Promise<void> {
  if (worker.account?.mode === "api" || worker.coder === "platform") return;
  await recordQuotaMeasure(env, tenantId, worker.coder, worker.account?.label ?? DEFAULT_ACCOUNT_LABEL, item);
}

/** One model turn of a CLI as a ledger row. */
export async function recordCoderUsage(
  env: Env,
  run: { tenantId: string; runId: string; projectId?: string; threadId?: string; taskId?: string },
  worker: CoderWorker,
  item: Extract<CoderItem, { kind: "usage" }>,
): Promise<void> {
  // The platform's models are booked by the gateway with their real provider and price; the CLI's count would double them.
  if (worker.coder === "platform") return;
  const model = item.model || worker.model || "default";
  const usage = { inputTokens: item.tokensIn, outputTokens: item.tokensOut, cacheReadTokens: item.cacheReadTokens };
  const billed = worker.account?.mode === "api";
  const listed = billed ? DEFAULT_MODEL_CONFIG.providers[API_PROVIDER[worker.coder] ?? ""]?.models.find((entry) => entry.id === model) : undefined;
  const known = listed && listed.inputUsdPerM !== undefined && listed.outputUsdPerM !== undefined;
  // An unknown model on a paid key counts with the high default, as in the cloud: an unknown price never hides cost.
  const price = billed ? effectivePrice(known ? { ...listed, inputUsdPerM: listed.inputUsdPerM!, outputUsdPerM: listed.outputUsdPerM! } : DEFAULT_PAID_PRICE, usage.inputTokens) : undefined;
  // A plan's turn also counts against its five-hour window and week (ADR 0059, Z1).
  if (!billed) await recordQuotaUse(env, run.tenantId, worker.coder, worker.account?.label ?? DEFAULT_ACCOUNT_LABEL, quotaUnits(model, usage), usage.inputTokens + usage.outputTokens);
  return recordModelCall(env, {
    ...run,
    agentId: "developer",
    step: item.step,
    provider: CODER_PROVIDER[worker.coder],
    model,
    status: "ok",
    tokensIn: usage.inputTokens,
    tokensOut: usage.outputTokens,
    cacheReadTokens: usage.cacheReadTokens,
    ...(price ? { price, ...costOf(usage, price), priceSource: known ? "catalog" : "paid_default" } : { priceSource: "subscription" }),
    keySource: billed ? "node-api-key" : "subscription",
  });
}
