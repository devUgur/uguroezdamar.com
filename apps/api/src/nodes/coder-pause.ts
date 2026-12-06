import type { Env } from "../env.ts";
import { recordQuotaHit } from "../usage/coder-quota.ts";
import { coderAccount } from "./coder-usage.ts";
import { coderOutKey, type NodeCoder, safeAccounts } from "./port.ts";

/** A dead sign-in or an API key's rate limit is the machine's own: it rests a while, then the next job tries again. */
const AUTH_OUT_SECONDS = 30 * 60;
/** The store keeps nothing shorter. */
const MIN_TTL_SECONDS = 60;

export interface CoderPause {
  /** Epoch milliseconds. */
  until: number;
  /** Whether the time came from the CLI's words or a known weekly reset, not from a guess. */
  known: boolean;
  window?: "session" | "week";
}

/**
 * A CLI on a node said its plan is used up or its sign-in no longer counts (ADR 0059, Z1). A used-up plan rests until
 * the time the CLI named, or a cautious guess, on every machine signed in under the same account: they share one quota.
 * A dead sign-in rests on this machine only. Dispatch and readiness read the same keys as before (`coderOutKey`).
 */
export async function pauseCoder(env: Env, tenantId: string, nodeId: string, coder: NodeCoder, reason: "limit" | "auth", said: string, now: number = Date.now()): Promise<CoderPause> {
  const account = reason === "limit" ? await coderAccount(env, tenantId, nodeId, coder) : null;
  // A dead sign-in, or an API key's rate limit (no plan, no window): this machine rests a while, as before.
  if (!account || account.mode !== "subscription") {
    await env.CONFIG.put(coderOutKey(nodeId, coder), reason, { expirationTtl: AUTH_OUT_SECONDS });
    return { until: now + AUTH_OUT_SECONDS * 1000, known: false };
  }
  const hit = await recordQuotaHit(env, tenantId, coder, account.label, said, now);
  const ttl = Math.max(MIN_TTL_SECONDS, Math.ceil((hit.pausedUntil - now) / 1000));
  await Promise.all((await nodesOn(env, tenantId, nodeId, coder, account.label)).map((id) => env.CONFIG.put(coderOutKey(id, coder), reason, { expirationTtl: ttl })));
  return { until: hit.pausedUntil, known: hit.known, window: hit.window };
}

/** This node and every other of the tenant whose CLI is signed in under the same account name. */
async function nodesOn(env: Env, tenantId: string, nodeId: string, coder: NodeCoder, label: string): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT id, capabilities_json FROM execution_nodes WHERE tenant_id = ? AND id <> ?").bind(tenantId, nodeId).all<{ id: string; capabilities_json: string | null }>();
  const same = results.filter((row) => {
    try {
      const accounts = safeAccounts((JSON.parse(row.capabilities_json ?? "null") as { accounts?: unknown } | null)?.accounts);
      return accounts.some((account) => account.coder === coder && account.mode === "subscription" && account.label === label);
    } catch {
      return false;
    }
  });
  return [nodeId, ...same.map((row) => row.id)];
}

/** "bis 15:00" in the owner's words, for the sentence that says why a CLI rests. */
export function pauseText(pause: CoderPause): string {
  const clock = new Date(pause.until).toLocaleString("de-DE", { timeZone: "Europe/Berlin", weekday: "short", hour: "2-digit", minute: "2-digit" });
  return pause.known ? `Es pausiert bis ${clock}.` : `Es pausiert bis etwa ${clock} und wird dann neu versucht.`;
}
