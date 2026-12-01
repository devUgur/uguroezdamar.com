import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { HostPlan } from "../../../../apps/api/src/usage/quotas.ts";
import { REPO_ROOT, run } from "./exec.ts";
import type { Stage } from "./stages.ts";

/**
 * Read access to the Cloudflare account through the Wrangler profile of this checkout (`pnpm ugur cf login`). The token
 * stays in memory: it is never printed, written or passed as an argument. Only `writePlan` changes anything, and only
 * one KV key.
 */
const API_DIR = resolve(REPO_ROOT, "apps/api");
const CF_API = "https://api.cloudflare.com/client/v4";

const config = (): string => readFileSync(resolve(API_DIR, "wrangler.jsonc"), "utf8");

/** The account the API deploys to, from apps/api/wrangler.jsonc (CF_ACCOUNT_ID). */
export function expectedAccountId(): string {
  const id = config().match(/"CF_ACCOUNT_ID":\s*"([0-9a-f]{32})"/)?.[1];
  if (!id) throw new Error("CF_ACCOUNT_ID fehlt in apps/api/wrangler.jsonc.");
  return id;
}

/** The CONFIG namespace of a stage: the first in the file is production, the one under `env.dev` is dev. */
export function configNamespace(stage: Stage, text: string = config()): string {
  const ids = [...text.matchAll(/"binding":\s*"CONFIG",\s*"id":\s*"([0-9a-f]{32})"/g)].map((match) => match[1] ?? "");
  const id = stage === "prod" ? ids[0] : ids[1];
  if (!id) throw new Error(`Kein KV-Namespace CONFIG für ${stage} in apps/api/wrangler.jsonc.`);
  return id;
}

export interface Account {
  id: string;
  token: string;
}

/** The profile's token, or null when nobody is signed in here. */
export function account(): Account | null {
  const answer = run("pnpm", ["exec", "wrangler", "auth", "token"], { cwd: API_DIR, capture: true });
  const token = answer.code === 0 ? answer.stdout.match(/[\w.-]{40,}/g)?.at(-1) : undefined;
  return token ? { id: expectedAccountId(), token } : null;
}

async function get<T>({ id, token }: Account, path: string): Promise<T> {
  const response = await fetch(`${CF_API}/accounts/${id}${path}`, { headers: { authorization: `Bearer ${token}` } });
  const answer = (await response.json().catch(() => null)) as { success?: boolean; result?: T; errors?: { message: string }[] } | null;
  if (!response.ok || !answer?.success) throw new Error(`Cloudflare ${path}: ${answer?.errors?.map((error) => error.message).join("; ") || response.status}`);
  return answer.result as T;
}

interface Subscription {
  price?: number;
  created_date?: string;
  current_period_start?: string;
  rate_plan?: { id?: string; public_name?: string };
}

/** What the account has booked, in the form the API stores. */
export function planFrom(subscriptions: Subscription[], databases: { uuid: string; name: string }[], now: number): HostPlan {
  const paid = subscriptions.find((entry) => entry.rate_plan?.id === "workers_paid");
  return {
    plan: paid ? "paid" : "free",
    label: paid?.rate_plan?.public_name ?? "Workers Free",
    usdPerMonth: paid?.price ?? 0,
    periodStart: paid?.current_period_start?.slice(0, 10) ?? null,
    since: paid?.created_date?.slice(0, 10) ?? null,
    syncedAt: now,
    databases: Object.fromEntries(databases.map((database) => [database.uuid, database.name])),
  };
}

export async function readPlan(target: Account): Promise<HostPlan> {
  const [subscriptions, databases] = await Promise.all([get<Subscription[]>(target, "/subscriptions"), get<{ uuid: string; name: string }[]>(target, "/d1/database?per_page=100")]);
  return planFrom(subscriptions, databases, Date.now());
}

const valueUrl = (target: Account, stage: Stage, key: string) => `${CF_API}/accounts/${target.id}/storage/kv/namespaces/${configNamespace(stage)}/values/${encodeURIComponent(key)}`;

/** The plan the API of a stage knows, as it is stored; null when there is none yet. */
export async function storedPlan(target: Account, stage: Stage, key: string): Promise<unknown> {
  const response = await fetch(valueUrl(target, stage, key), { headers: { authorization: `Bearer ${target.token}` } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`KV ${stage}: ${response.status}`);
  return response.json().catch(() => null);
}

export async function writePlan(target: Account, stage: Stage, key: string, plan: HostPlan): Promise<void> {
  const response = await fetch(valueUrl(target, stage, key), { method: "PUT", headers: { authorization: `Bearer ${target.token}`, "content-type": "application/json" }, body: JSON.stringify(plan) });
  if (!response.ok) throw new Error(`KV ${stage}: ${response.status}`);
}
