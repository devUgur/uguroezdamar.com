import type { Env } from "../env.ts";
import { digest } from "../nodes/routes.ts";
import { VaultError } from "./crypto.ts";
import { recordAudit, type Target } from "./store.ts";

/**
 * Read tokens of the vault (ADR 0065, point 2): a CI job or a script reads the variables of exactly one project on
 * exactly one stage, and nothing else. As machine access (ADR 0080) a token names what it is for, may be limited to
 * some names, and is renewed with an overlap. 256 random bits, shown once, kept as SHA-256 only; the lookup is by that hash.
 * A token always expires.
 */
export const VARIABLE_TOKEN_PREFIX = "ugvar_";
const TOKEN = /^ugvar_[0-9a-f]{64}$/;
const NAME = /^[^\p{C}<>"'`\\]{1,60}$/u;
const MAX_OPEN = 20;
const DEFAULT_DAYS = 90;
const MAX_DAYS = 365;
const DAY = 86_400;
const HOUR = 3_600;
/** What an access is for (ADR 0080). It changes nothing about what the token may do; it says who holds it. */
export const PURPOSES = ["ci", "deploy", "agent", "local"] as const;
export type Purpose = (typeof PURPOSES)[number];
/** A name, or a prefix ending in `*`. */
const PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,99}\*?$/;
const MAX_PATTERNS = 50;
/** How long the earlier token still works after a renewal, so that every holder can be moved over. */
const DEFAULT_GRACE_HOURS = 24;
const MAX_GRACE_HOURS = 168;

/** Whether a name is one the patterns allow; no patterns allow every name. */
export function allows(patterns: readonly string[] | null, name: string): boolean {
  if (!patterns) return true;
  return patterns.some((pattern) => (pattern.endsWith("*") ? name.startsWith(pattern.slice(0, -1)) : name === pattern));
}

function patternsOf(input: unknown): string[] | null {
  if (input === undefined || input === null || input === "") return null;
  const list = Array.isArray(input) ? input : typeof input === "string" ? input.split(",") : null;
  const patterns = list?.map((entry) => (typeof entry === "string" ? entry.trim() : "")).filter(Boolean) ?? [];
  if (!list || !patterns.length || patterns.length > MAX_PATTERNS || patterns.some((pattern) => !PATTERN.test(pattern))) {
    throw new VaultError(`Umfang: 1 bis ${MAX_PATTERNS} Namen, jeder ein Variablenname oder ein Anfang mit * am Ende (z. B. CLOUDFLARE_*).`, 400);
  }
  return [...new Set(patterns)].sort();
}

const storedPatterns = (text: string | null): string[] | null => {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(text);
    // A stored scope that cannot be read allows nothing: never the whole stage by accident.
    return Array.isArray(value) && value.every((entry) => typeof entry === "string") ? (value as string[]) : [];
  } catch {
    return [];
  }
};

export interface ReadToken {
  id: string;
  name: string;
  stage: Target;
  createdAt: number;
  expiresAt: number;
  lastUsedAt: number | null;
  createdBy: string | null;
  purpose: Purpose;
  /** The names it may read; null reads the whole stage. */
  names: string[] | null;
  /** The token it was issued to follow. */
  replaces: string | null;
}

interface TokenRow extends Omit<ReadToken, "names" | "purpose"> {
  purpose: string;
  names: string | null;
}

const COLUMNS = "id, name, stage, created_at AS createdAt, expires_at AS expiresAt, last_used_at AS lastUsedAt, created_by AS createdBy, purpose, names, replaces";
const entryOf = (row: TokenRow): ReadToken => ({
  ...row,
  createdAt: Number(row.createdAt),
  expiresAt: Number(row.expiresAt),
  lastUsedAt: row.lastUsedAt === null ? null : Number(row.lastUsedAt),
  purpose: PURPOSES.find((purpose) => purpose === row.purpose) ?? "ci",
  names: storedPatterns(row.names),
});

export async function listTokens(env: Env, tenantId: string, projectId: string): Promise<ReadToken[]> {
  const { results } = await env.DB.prepare(`SELECT ${COLUMNS} FROM variable_tokens WHERE tenant_id = ? AND project_id = ? AND revoked_at IS NULL ORDER BY created_at`).bind(tenantId, projectId).all<TokenRow>();
  return results.map(entryOf);
}

function daysOf(input: unknown): number {
  const days = input === undefined || input === null || input === "" ? DEFAULT_DAYS : Number(input);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new VaultError(`Gültigkeit: 1 bis ${MAX_DAYS} Tage.`, 400);
  return days;
}

async function issue(env: Env, tenantId: string, actor: string, projectId: string, entry: Omit<ReadToken, "id" | "createdAt" | "lastUsedAt" | "createdBy">): Promise<{ token: string; entry: ReadToken }> {
  const now = Math.floor(Date.now() / 1000);
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = VARIABLE_TOKEN_PREFIX + [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const made: ReadToken = { ...entry, id: crypto.randomUUID(), createdAt: now, lastUsedAt: null, createdBy: actor };
  await env.DB.prepare("INSERT INTO variable_tokens (id, tenant_id, project_id, stage, name, token_hash, expires_at, created_by, created_at, purpose, names, replaces) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(made.id, tenantId, projectId, made.stage, made.name, await digest(token), made.expiresAt, actor, now, made.purpose, made.names ? JSON.stringify(made.names) : null, made.replaces)
    .run();
  return { token, entry: made };
}

const scopeText = (names: string[] | null) => (names ? `nur ${names.join(", ")}` : "ganze Stufe");

export async function createToken(env: Env, tenantId: string, actor: string, projectId: string, input: { name?: unknown; stage: Target; days?: unknown; purpose?: unknown; names?: unknown }): Promise<{ token: string; entry: ReadToken }> {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!NAME.test(name)) throw new VaultError("Name: 1 bis 60 Zeichen, ohne < > \" ' ` \\ und Steuerzeichen.", 400);
  const days = daysOf(input.days);
  const purpose = input.purpose === undefined || input.purpose === null || input.purpose === "" ? "ci" : PURPOSES.find((value) => value === input.purpose);
  if (!purpose) throw new VaultError(`Zweck: ${PURPOSES.join(" | ")}`, 400);
  const names = patternsOf(input.names);
  const now = Math.floor(Date.now() / 1000);
  const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM variable_tokens WHERE tenant_id = ? AND project_id = ? AND revoked_at IS NULL AND expires_at > ?").bind(tenantId, projectId, now).first<{ n: number }>();
  if (Number(open?.n ?? 0) >= MAX_OPEN) throw new VaultError(`Höchstens ${MAX_OPEN} gültige Tokens je Projekt; widerrufe zuerst eins.`, 409);
  const made = await issue(env, tenantId, actor, projectId, { name, stage: input.stage, expiresAt: now + days * DAY, purpose, names, replaces: null });
  await recordAudit(env, tenantId, { kind: "project", id: projectId }, { action: "token_created", stage: input.stage, actor, detail: `${name}, ${days} Tage, ${purpose}, ${scopeText(names)}` });
  return made;
}

/**
 * A successor for a token that is about to run out, or that may have been seen: same name, stage, purpose and scope.
 * The earlier one keeps working for `graceHours` so every holder can be moved over, then it is over; 0 ends it now.
 */
export async function renewToken(env: Env, tenantId: string, actor: string, projectId: string, id: string, input: { days?: unknown; graceHours?: unknown }): Promise<{ token: string; entry: ReadToken; previousUntil: number } | null> {
  const days = daysOf(input.days);
  const grace = input.graceHours === undefined || input.graceHours === null || input.graceHours === "" ? DEFAULT_GRACE_HOURS : Number(input.graceHours);
  if (!Number.isInteger(grace) || grace < 0 || grace > MAX_GRACE_HOURS) throw new VaultError(`Übergang: 0 bis ${MAX_GRACE_HOURS} Stunden.`, 400);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(`SELECT ${COLUMNS} FROM variable_tokens WHERE tenant_id = ? AND project_id = ? AND id = ? AND revoked_at IS NULL`).bind(tenantId, projectId, id).first<TokenRow>();
  if (!row) return null;
  const before = entryOf(row);
  // One successor at a time: a second renewal of the same token would leave three that work.
  const followed = await env.DB.prepare("SELECT id FROM variable_tokens WHERE tenant_id = ? AND project_id = ? AND replaces = ? AND revoked_at IS NULL AND expires_at > ?").bind(tenantId, projectId, id, now).first<{ id: string }>();
  if (followed) throw new VaultError("Dieses Token hat schon einen Nachfolger; erneuere den.", 409);
  const made = await issue(env, tenantId, actor, projectId, { name: before.name, stage: before.stage, expiresAt: now + days * DAY, purpose: before.purpose, names: before.names, replaces: id });
  const previousUntil = Math.min(before.expiresAt, now + grace * HOUR);
  await env.DB.prepare("UPDATE variable_tokens SET expires_at = ? WHERE tenant_id = ? AND project_id = ? AND id = ?").bind(previousUntil, tenantId, projectId, id).run();
  await recordAudit(env, tenantId, { kind: "project", id: projectId }, { action: "token_renewed", stage: before.stage, actor, detail: `${before.name}, ${days} Tage, Vorgänger noch ${grace} Stunden` });
  return { ...made, previousUntil };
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
  /** The names it may read; null reads the whole stage. */
  names: string[] | null;
  /** When it runs out, so a client can say so in time. */
  expiresAt: number;
}

/** What a bearer token may read, or null: unknown, revoked, expired, or its project is gone. */
export async function grantOf(env: Env, request: Request): Promise<TokenGrant | null> {
  const header = request.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!TOKEN.test(token)) return null;
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `/* tenant:platform */ SELECT token.id AS id, token.tenant_id AS tenantId, token.project_id AS projectId, token.stage AS stage, token.name AS name, token.last_used_at AS lastUsedAt,
            token.names AS names, token.expires_at AS expiresAt, token.purpose AS purpose
       FROM variable_tokens token JOIN projects project ON project.id = token.project_id AND project.tenant_id = token.tenant_id
      WHERE token.token_hash = ? AND token.revoked_at IS NULL AND token.expires_at > ? AND project.status = 'active'`,
  )
    .bind(await digest(token), now)
    .first<{ id: string; tenantId: string; projectId: string; stage: Target; name: string; lastUsedAt: number | null; names: string | null; expiresAt: number; purpose: string }>();
  if (!row) return null;
  if (!row.lastUsedAt || now - Number(row.lastUsedAt) > 60) {
    await env.DB.prepare("UPDATE variable_tokens SET last_used_at = ? WHERE tenant_id = ? AND id = ?").bind(now, row.tenantId, row.id).run();
  }
  return { tenantId: row.tenantId, projectId: row.projectId, stage: row.stage, actor: `token:${row.name}`, names: storedPatterns(row.names), expiresAt: Number(row.expiresAt) };
}
