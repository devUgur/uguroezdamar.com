import type { Env } from "../env.ts";
import { decryptSecret, encryptSecret } from "../models/credentials.ts";
import { GithubAccessError } from "./app.ts";
import { readState } from "./connect.ts";

/**
 * The user sign-in that comes with installing the platform's app (request_oauth_on_install, ADR 0046). Installation
 * tokens let the agents work as a bot; this user access covers what GitHub keeps from bots, such as Projects V2 on
 * personal accounts. Stored sealed per tenant and renewed before it expires.
 */
const RENEW_MARGIN_SECONDS = 300;

interface TokenAnswer {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  error?: string;
  error_description?: string;
}

async function exchange(env: Env, params: Record<string, string>, fetcher: typeof fetch): Promise<TokenAnswer> {
  if (!env.AGENT_GH_CLIENT_ID || !env.AGENT_GH_CLIENT_SECRET) throw new GithubAccessError("Die GitHub App hat keinen OAuth-Client (neu aus dem Manifest anlegen).", 503);
  const response = await fetcher("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", "user-agent": "uguroezdamar-api" },
    body: JSON.stringify({ client_id: env.AGENT_GH_CLIENT_ID, client_secret: env.AGENT_GH_CLIENT_SECRET, ...params }),
  });
  const answer = (await response.json().catch(() => ({}))) as TokenAnswer;
  if (!response.ok || answer.error || !answer.access_token) throw new GithubAccessError(answer.error_description ?? answer.error ?? `GitHub antwortet mit ${response.status}.`, 502);
  return answer;
}

async function store(env: Env, tenantId: string, login: string, answer: TokenAnswer, now: number): Promise<void> {
  const access = await encryptSecret(env, tenantId, "github-user:access", answer.access_token ?? "");
  const refresh = answer.refresh_token ? await encryptSecret(env, tenantId, "github-user:refresh", answer.refresh_token) : null;
  await env.DB.prepare(
    `INSERT INTO github_user_tokens (tenant_id, login, access_token, access_token_iv, refresh_token, refresh_token_iv, expires_at, refresh_expires_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, unixepoch())
     ON CONFLICT(tenant_id) DO UPDATE SET login = excluded.login, access_token = excluded.access_token, access_token_iv = excluded.access_token_iv,
       refresh_token = excluded.refresh_token, refresh_token_iv = excluded.refresh_token_iv, expires_at = excluded.expires_at,
       refresh_expires_at = excluded.refresh_expires_at, updated_at = unixepoch()`,
  )
    .bind(
      tenantId,
      login,
      access.ciphertext,
      access.iv,
      refresh?.ciphertext ?? null,
      refresh?.iv ?? null,
      answer.expires_in ? now + answer.expires_in : null,
      answer.refresh_token_expires_in ? now + answer.refresh_token_expires_in : null,
    )
    .run();
}

/** GitHub's return after installing: the code becomes the tenant's user access. Returns a notice for the portal. */
export async function completeUserAuthorization(env: Env, state: string, code: string, fetcher: typeof fetch = fetch, now = Math.floor(Date.now() / 1000)): Promise<string> {
  const payload = await readState(env, state);
  if (!payload || !/^[A-Za-z0-9_-]{1,100}$/.test(code)) return "Die GitHub-Anmeldung kam ohne gültigen Code; Projects bleibt aus, bis du dich erneut verbindest.";
  try {
    const answer = await exchange(env, { code }, fetcher);
    const user = await fetcher("https://api.github.com/user", {
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${answer.access_token}`, "user-agent": "uguroezdamar-api" },
    }).then((response) => (response.ok ? (response.json() as Promise<{ login?: string }>) : {}));
    await store(env, payload.t, (user as { login?: string }).login ?? "", answer, now);
    return `Als ${(user as { login?: string }).login ?? "GitHub-Benutzer"} angemeldet.`;
  } catch (error) {
    console.error("github user sign-in failed", error instanceof Error ? error.message : error);
    return "Die GitHub-Anmeldung ist fehlgeschlagen; die Agenten arbeiten trotzdem über die Installation.";
  }
}

/** The tenant's user access, renewed when it is about to expire; null when nobody signed in. */
export async function userToken(env: Env, tenantId: string, fetcher: typeof fetch = fetch, now = Math.floor(Date.now() / 1000)): Promise<string | null> {
  const row = await env.DB.prepare("SELECT login, access_token, access_token_iv, refresh_token, refresh_token_iv, expires_at, refresh_expires_at FROM github_user_tokens WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ login: string; access_token: string; access_token_iv: string; refresh_token: string | null; refresh_token_iv: string | null; expires_at: number | null; refresh_expires_at: number | null }>();
  if (!row) return null;
  if (!row.expires_at || row.expires_at - RENEW_MARGIN_SECONDS > now) return decryptSecret(env, tenantId, "github-user:access", { ciphertext: row.access_token, iv: row.access_token_iv });
  if (!row.refresh_token || !row.refresh_token_iv || (row.refresh_expires_at && row.refresh_expires_at <= now)) return null;
  const refresh = await decryptSecret(env, tenantId, "github-user:refresh", { ciphertext: row.refresh_token, iv: row.refresh_token_iv });
  const answer = await exchange(env, { grant_type: "refresh_token", refresh_token: refresh }, fetcher);
  await store(env, tenantId, row.login, answer, now);
  return answer.access_token ?? null;
}

/** Who signed in for the tenant, without any token. */
export async function userSignIn(env: Env, tenantId: string): Promise<{ login: string; renewableUntil: number | null } | null> {
  const row = await env.DB.prepare("SELECT login, refresh_expires_at FROM github_user_tokens WHERE tenant_id = ?").bind(tenantId).first<{ login: string; refresh_expires_at: number | null }>();
  return row ? { login: row.login, renewableUntil: row.refresh_expires_at } : null;
}
