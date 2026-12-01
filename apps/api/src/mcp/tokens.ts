import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { digest } from "../nodes/routes.ts";

/**
 * The devices that reach the platform as an MCP server (ADR 0058, B6). A device's token is 256 random bits, shown once
 * and kept only as its SHA-256; the lookup is by that hash, so comparing it leaks no timing about the token. A device
 * acts without scopes: it starts and answers plans like the owner's work tools, and every admin route stays the portal's.
 */
export const MCP_TOKEN_PREFIX = "ugmcp_";
/** A device's name as the owner writes it; nothing a page or a log could read as markup or control. */
const NAME = /^[^\p{C}<>"'`\\]{1,60}$/u;

export interface McpDevice {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export async function createMcpToken(env: Env, caller: Caller, name: string): Promise<{ device: McpDevice; token: string } | { error: string }> {
  const clean = name.trim();
  if (!NAME.test(clean)) return { error: "Name: 1 bis 60 Zeichen, ohne < > \" ' ` \\ und Steuerzeichen." };
  const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM mcp_tokens WHERE tenant_id = ? AND revoked_at IS NULL").bind(caller.tenantId).first<{ n: number }>();
  if ((open?.n ?? 0) >= 20) return { error: "Höchstens 20 Geräte; widerrufe zuerst eins." };
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = MCP_TOKEN_PREFIX + [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO mcp_tokens (id, tenant_id, name, token_hash, created_by) VALUES (?, ?, ?, ?, ?)")
    .bind(id, caller.tenantId, clean, await digest(token), caller.actor).run();
  return { device: { id, name: clean, createdAt: Math.floor(Date.now() / 1000), lastUsedAt: null }, token };
}

export async function listMcpDevices(env: Env, tenantId: string): Promise<McpDevice[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, name, created_at AS createdAt, last_used_at AS lastUsedAt FROM mcp_tokens WHERE tenant_id = ? AND revoked_at IS NULL ORDER BY created_at",
  ).bind(tenantId).all<McpDevice>();
  return results;
}

export async function revokeMcpToken(env: Env, tenantId: string, id: string): Promise<boolean> {
  const result = await env.DB.prepare("UPDATE mcp_tokens SET revoked_at = unixepoch() WHERE tenant_id = ? AND id = ? AND revoked_at IS NULL").bind(tenantId, id).run();
  return result.meta.changes > 0;
}

/** The caller behind a device's bearer token, or null. Last use is written at most once a minute. */
export async function mcpCaller(env: Env, request: Request): Promise<Caller | null> {
  const header = request.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!/^ugmcp_[0-9a-f]{64}$/.test(token)) return null;
  const row = await env.DB.prepare("/* tenant:platform */ SELECT id, tenant_id, name, last_used_at FROM mcp_tokens WHERE token_hash = ? AND revoked_at IS NULL")
    .bind(await digest(token)).first<{ id: string; tenant_id: string; name: string; last_used_at: number | null }>();
  if (!row) return null;
  const now = Math.floor(Date.now() / 1000);
  if (!row.last_used_at || now - row.last_used_at > 60) {
    await env.DB.prepare("UPDATE mcp_tokens SET last_used_at = ? WHERE tenant_id = ? AND id = ?").bind(now, row.tenant_id, row.id).run();
  }
  return { actor: `mcp:${row.name}`, tenantId: row.tenant_id, scopes: [] };
}
