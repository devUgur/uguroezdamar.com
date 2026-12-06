import type { Env } from "../env.ts";
import { digest } from "../nodes/routes.ts";
import { VaultError } from "./crypto.ts";
import { recordAudit, type Target } from "./store.ts";

/**
 * Read tokens of the vault (ADR 0065, point 2): a CI job or a script reads the variables of exactly one project on
 * exactly one stage, and nothing else. 256 random bits, shown once, kept as SHA-256 only; the lookup is by that hash.
 * A token always expires.
 */
export const VARIABLE_TOKEN_PREFIX = "ugvar_";
const TOKEN = /^ugvar_[0-9a-f]{64}$/;
const NAME = /^[^\p{C}<>"'`\\]{1,60}$/u;
const MAX_OPEN = 20;
const DEFAULT_DAYS = 90;
const MAX_DAYS = 365;
const DAY = 86_400;

export interface ReadToken {
  id: string;
  name: string;
  stage: Target;
  createdAt: number;
  expiresAt: number;
  lastUsedAt: number | null;
  createdBy: string | null;
}

export async function listTokens(env: Env, tenantId: string, projectId: string): Promise<ReadToken[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, name, stage, created_at AS createdAt, expires_at AS expiresAt, last_used_at AS lastUsedAt, created_by AS createdBy
       FROM variable_tokens WHERE tenant_id = ? AND project_id = ? AND revoked_at IS NULL ORDER BY created_at`,
  )
    .bind(tenantId, projectId)
    .all<ReadToken>();
  return results.map((row) => ({ ...row, createdAt: Number(row.createdAt), expiresAt: Number(row.expiresAt), lastUsedAt: row.lastUsedAt === null ? null : Number(row.lastUsedAt) }));
}

export async function createToken(env: Env, tenantId: string, actor: string, projectId: string, input: { name?: unknown; stage: Target; days?: unknown }): Promise<{ token: string; entry: ReadToken }> {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!NAME.test(name)) throw new VaultError("Name: 1 bis 60 Zeichen, ohne < > \" ' ` \\ und Steuerzeichen.", 400);
  const days = input.days === undefined || input.days === null || input.days === "" ? DEFAULT_DAYS : Number(input.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new VaultError(`Gültigkeit: 1 bis ${MAX_DAYS} Tage.`, 400);
  const now = Math.floor(Date.now() / 1000);
  const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM variable_tokens WHERE tenant_id = ? AND project_id = ? AND revoked_at IS NULL AND expires_at > ?").bind(tenantId, projectId, now).first<{ n: number }>();
  if (Number(open?.n ?? 0) >= MAX_OPEN) throw new VaultError(`Höchstens ${MAX_OPEN} gültige Tokens je Projekt; widerrufe zuerst eins.`, 409);
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = VARIABLE_TOKEN_PREFIX + [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const entry: ReadToken = { id: crypto.randomUUID(), name, stage: input.stage, createdAt: now, expiresAt: now + days * DAY, lastUsedAt: null, createdBy: actor };
  await env.DB.prepare("INSERT INTO variable_tokens (id, tenant_id, project_id, stage, name, token_hash, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(entry.id, tenantId, projectId, entry.stage, name, await digest(token), entry.expiresAt, actor, now)
    .run();
  await recordAudit(env, tenantId, { kind: "project", id: projectId }, { action: "token_created", stage: entry.stage, actor, detail: `${name}, ${days} Tage` });
  return { token, entry };
}

export async function revokeToken(env: Env, tenantId: string, actor: string, projectId: string, id: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT name, stage FROM variable_tokens WHERE tenant_id = ? AND project_id = ? AND id = ? AND revoked_at IS NULL").bind(tenantId, projectId, id).first<{ name: string; stage: string }>();
  if (!row) return false;
  await env.DB.prepare("UPDATE variable_tokens SET revoked_at = unixepoch() WHERE tenant_id = ? AND project_id = ? AND id = ?").bind(tenantId, projectId, id).run();
  await recordAudit(env, tenantId, { kind: "project", id: projectId }, { action: "token_revoked", stage: row.stage, actor, detail: row.name });
  return true;
}

export interface TokenGrant {
  tenantId: string;
  projectId: string;
  stage: Target;
  /** Who the log names for a delivery. */
  actor: string;
}

/** What a bearer token may read, or null: unknown, revoked, expired, or its project is gone. */
export async function grantOf(env: Env, request: Request): Promise<TokenGrant | null> {
  const header = request.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!TOKEN.test(token)) return null;
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `/* tenant:platform */ SELECT token.id AS id, token.tenant_id AS tenantId, token.project_id AS projectId, token.stage AS stage, token.name AS name, token.last_used_at AS lastUsedAt
       FROM variable_tokens token JOIN projects project ON project.id = token.project_id AND project.tenant_id = token.tenant_id
      WHERE token.token_hash = ? AND token.revoked_at IS NULL AND token.expires_at > ? AND project.status = 'active'`,
  )
    .bind(await digest(token), now)
    .first<{ id: string; tenantId: string; projectId: string; stage: Target; name: string; lastUsedAt: number | null }>();
  if (!row) return null;
  if (!row.lastUsedAt || now - Number(row.lastUsedAt) > 60) {
    await env.DB.prepare("UPDATE variable_tokens SET last_used_at = ? WHERE tenant_id = ? AND id = ?").bind(now, row.tenantId, row.id).run();
  }
  return { tenantId: row.tenantId, projectId: row.projectId, stage: row.stage, actor: `token:${row.name}` };
}
