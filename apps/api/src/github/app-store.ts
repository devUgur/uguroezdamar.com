import type { Env } from "../env.ts";
import { decryptSecret, encryptSecret, keyStoreConfigured } from "../models/credentials.ts";
import { GithubAccessError } from "./app.ts";

/**
 * The GitHub App's credentials in the database (ADR 0046), sealed with the platform key. Every request and every
 * agent stage loads them once into its Env (`loadGithubApp`), so the rest of the GitHub code reads them as before.
 * A stored app wins over the old secrets; without one the old secrets still work (transition, ADR 0046 step G4).
 */
const SEAL_SCOPE = "platform";
const RECHECK_MS = 60_000;

export interface StoredApp {
  appId: number;
  slug: string;
  ownerLogin: string;
  clientId: string;
  privateKey: string;
  webhookSecret: string;
  clientSecret: string;
}

interface AppRow {
  app_id: number;
  slug: string;
  owner_login: string;
  client_id: string;
  private_key: string;
  private_key_iv: string;
  webhook_secret: string;
  webhook_secret_iv: string;
  client_secret: string;
  client_secret_iv: string;
}

const loaded = new WeakMap<object, number>();

/** Puts a stored app into this Env; checks again at most once a minute. Never throws: GitHub calls report it. */
export async function loadGithubApp(env: Env, now = Date.now()): Promise<void> {
  const last = loaded.get(env);
  if (last !== undefined && now - last < RECHECK_MS) return;
  loaded.set(env, now);
  try {
    const app = await storedApp(env);
    if (!app) return;
    Object.assign(env, {
      AGENT_GH_APP_ID: String(app.appId),
      AGENT_GH_APP_PRIVATE_KEY: app.privateKey,
      AGENT_GH_WEBHOOK_SECRET: app.webhookSecret,
      AGENT_GH_CLIENT_ID: app.clientId,
      AGENT_GH_CLIENT_SECRET: app.clientSecret,
      AGENT_GH_APP_SLUG: app.slug,
      GITHUB_APP_SOURCE: "database",
    });
  } catch (error) {
    console.error("github app not loaded", error instanceof Error ? error.message : error);
  }
}

/** Forget what this Env loaded, e.g. right after the app was registered. */
export function reloadGithubApp(env: Env): void {
  loaded.delete(env);
}

export async function storedApp(env: Env): Promise<StoredApp | null> {
  const row = await env.DB.prepare("/* tenant:platform */ SELECT app_id, slug, owner_login, client_id, private_key, private_key_iv, webhook_secret, webhook_secret_iv, client_secret, client_secret_iv FROM github_app WHERE id = 1").first<AppRow>();
  if (!row) return null;
  const open = (name: string, ciphertext: string, iv: string) => decryptSecret(env, SEAL_SCOPE, `github-app:${name}`, { ciphertext, iv });
  const [privateKey, webhookSecret, clientSecret] = await Promise.all([
    open("private-key", row.private_key, row.private_key_iv),
    open("webhook-secret", row.webhook_secret, row.webhook_secret_iv),
    open("client-secret", row.client_secret, row.client_secret_iv),
  ]);
  return { appId: Number(row.app_id), slug: row.slug, ownerLogin: row.owner_login, clientId: row.client_id, privateKey, webhookSecret, clientSecret };
}

/** Public facts of the stored app, without any secret. */
export async function appSummary(env: Env): Promise<{ appId: number; slug: string; ownerLogin: string; createdAt: number } | null> {
  const row = await env.DB.prepare("/* tenant:platform */ SELECT app_id, slug, owner_login, created_at FROM github_app WHERE id = 1").first<{ app_id: number; slug: string; owner_login: string; created_at: number }>();
  return row ? { appId: Number(row.app_id), slug: row.slug, ownerLogin: row.owner_login, createdAt: Number(row.created_at) } : null;
}

/** What GitHub returns when it converts a manifest code (POST /app-manifests/{code}/conversions). */
export interface ManifestConversion {
  id: number;
  slug: string;
  owner: { login: string } | null;
  client_id: string;
  client_secret: string;
  webhook_secret: string | null;
  pem: string;
}

export async function saveApp(env: Env, conversion: ManifestConversion, actor: string): Promise<void> {
  if (!keyStoreConfigured(env)) throw new GithubAccessError("PROVIDER_KEYS_SECRET fehlt: ohne Plattform-Schlüssel lassen sich die Zugangsdaten der App nicht sicher speichern.", 503);
  if (!conversion.webhook_secret) throw new GithubAccessError("GitHub hat kein Webhook-Secret geliefert.", 502);
  const seal = (name: string, value: string) => encryptSecret(env, SEAL_SCOPE, `github-app:${name}`, value);
  const [key, hook, client] = await Promise.all([seal("private-key", conversion.pem), seal("webhook-secret", conversion.webhook_secret), seal("client-secret", conversion.client_secret)]);
  await env.DB.prepare(
    `/* tenant:platform */ INSERT INTO github_app (id, app_id, slug, owner_login, client_id, private_key, private_key_iv, webhook_secret, webhook_secret_iv, client_secret, client_secret_iv, created_by)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET app_id = excluded.app_id, slug = excluded.slug, owner_login = excluded.owner_login, client_id = excluded.client_id,
       private_key = excluded.private_key, private_key_iv = excluded.private_key_iv, webhook_secret = excluded.webhook_secret, webhook_secret_iv = excluded.webhook_secret_iv,
       client_secret = excluded.client_secret, client_secret_iv = excluded.client_secret_iv, created_by = excluded.created_by, created_at = unixepoch()`,
  )
    .bind(conversion.id, conversion.slug, conversion.owner?.login ?? "", conversion.client_id, key.ciphertext, key.iv, hook.ciphertext, hook.iv, client.ciphertext, client.iv, actor)
    .run();
  // Caches of the old app (installations, slug, tokens) must not outlive it.
  await Promise.all(["github:installations", "github:app-slug"].map((key) => env.CONFIG.delete(key)));
  reloadGithubApp(env);
}
