import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { githubToken } from "../github/credentials.ts";
import { type SourceGrant, sourceGrantKey } from "./executor.ts";
import { nodeSessionName } from "./port.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROJECT = /^[a-z0-9-]{1,60}$/;

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export async function digest(value: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function fingerprint(value: string, key: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const hash = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function parseBody(request: Request): Promise<Record<string, unknown> | null> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 4_096) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 4_096) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let value: unknown;
  try { value = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/**
 * At most ten public attempts a minute from one address, for pairing and for asking to be linked. The address itself
 * is not kept: only a keyed hash for the short window.
 */
export async function tooManyAttempts(request: Request, env: Env): Promise<boolean> {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const ipHash = await fingerprint(ip, env.API_SERVICE_TOKEN ?? "");
  const windowStart = Math.floor(Date.now() / 60_000) * 60;
  await env.DB.prepare("DELETE FROM node_enrollment_attempts WHERE window_start < ?").bind(windowStart - 86_400).run();
  const limit = await env.DB.prepare(
    `INSERT INTO node_enrollment_attempts (ip_hash, window_start, attempts) VALUES (?, ?, 1)
     ON CONFLICT (ip_hash) DO UPDATE SET
       attempts = CASE WHEN node_enrollment_attempts.window_start = excluded.window_start THEN node_enrollment_attempts.attempts + 1 ELSE 1 END,
       window_start = excluded.window_start RETURNING attempts`,
  ).bind(ipHash, windowStart).first<{ attempts: number }>();
  return Number(limit?.attempts ?? 0) > 10;
}

/** Whether the text is an Ed25519 public key (SPKI, base64url): only such a key is stored for a machine. */
export async function validEd25519Key(publicKey: string): Promise<boolean> {
  try {
    const base64 = publicKey.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(publicKey.length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    await crypto.subtle.importKey("spki", bytes, { name: "Ed25519" }, false, ["verify"]);
    return true;
  } catch {
    return false;
  }
}

/** Public one-time exchange. Possession of a live pairing code is the only authority this route accepts. */
export async function handlePublicNodeEnroll(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Methode nicht erlaubt" }, 405);
  if (!env.API_SERVICE_TOKEN) return json({ error: "Pairing ist nicht verfügbar." }, 503);
  const input = await parseBody(request);
  const code = typeof input?.code === "string" && /^[A-Za-z0-9_-]{40,48}$/.test(input.code) ? input.code : null;
  const nodeId = typeof input?.nodeId === "string" && UUID.test(input.nodeId) ? input.nodeId : null;
  const publicKey = typeof input?.publicKey === "string" && /^[A-Za-z0-9_-]{40,256}$/.test(input.publicKey) ? input.publicKey : null;
  if (!code || !nodeId || !publicKey) return json({ error: "Pairing-Code oder Geräteschlüssel ungültig oder abgelaufen." }, 400);

  if (await tooManyAttempts(request, env)) return json({ error: "Zu viele Pairing-Versuche. Bitte eine Minute warten." }, 429);
  // Verify that this is a valid Ed25519 SPKI key before persisting it.
  if (!(await validEd25519Key(publicKey))) return json({ error: "Pairing-Code oder Geräteschlüssel ungültig oder abgelaufen." }, 400);

  const codeHash = await digest(code);
  const now = Math.floor(Date.now() / 1000);
  // D1 batch is transactional: the token consumption and paired node either both persist or neither does.
  const results = await env.DB.batch([
    env.DB.prepare(
      `/* tenant:platform */ INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, project_id, public_key)
       SELECT ?, tenant_id, id, name, project_id, ? FROM node_enrollments
       WHERE code_hash = ? AND consumed_at IS NULL AND expires_at > ?`,
    ).bind(nodeId, publicKey, codeHash, now),
    env.DB.prepare(
      // The code is the authority here: its row names the tenant, so no tenant filter is possible before it.
      `/* tenant:platform */ UPDATE node_enrollments SET consumed_at = ? WHERE code_hash = ? AND consumed_at IS NULL
       AND EXISTS (SELECT 1 FROM execution_nodes WHERE enrollment_id = node_enrollments.id AND id = ?)`,
    ).bind(now, codeHash, nodeId),
  ]);
  if (Number(results[0]?.meta.changes ?? 0) !== 1) return json({ error: "Pairing-Code oder Geräteschlüssel ungültig oder abgelaufen." }, 400);
  const node = await env.DB.prepare(
    "SELECT tenant_id, project_id, name FROM execution_nodes WHERE tenant_id = (SELECT tenant_id FROM node_enrollments WHERE code_hash = ?) AND id = ?",
  ).bind(codeHash, nodeId).first<{ tenant_id: string; project_id: string | null; name: string }>();
  if (node) {
    try { await emit(env, { tenantId: node.tenant_id, projectId: node.project_id ?? undefined, type: "node_registered", data: { nodeId, name: node.name } }); }
    catch { console.error("node registration audit event failed", nodeId); }
  }
  return json({ nodeId, status: "paired", message: "Gerät registriert. Es übernimmt Prüfungen und Umsetzung, sobald es mit `pnpm ugur node connect` verbunden ist." }, 201);
}

/**
 * POST /api/nodes/state, public: a machine asks whether the identities it holds still count. Removing a workplace in
 * the Office revokes it here, but its key stays on the machine; without this answer the machine believes it is still
 * paired and refuses to be paired again. The answer is "active" or "removed" and nothing else, for ids the asker
 * already has: random UUIDs, which name no tenant and open nothing.
 */
export async function handlePublicNodeState(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const input = await parseBody(request);
  const given = Array.isArray(input?.nodeIds) ? input.nodeIds : [];
  const ids = [...new Set(given.filter((id): id is string => typeof id === "string" && UUID.test(id)).map((id) => id.toLowerCase()))].slice(0, 8);
  if (!ids.length || ids.length !== given.length) return json({ error: "The request is incomplete." }, 400);
  if (await tooManyAttempts(request, env)) return json({ error: "Too many attempts. Wait a minute." }, 429);
  // The id is the whole question: the row names its tenant, so no tenant filter is possible before it.
  const rows = await env.DB.prepare(`/* tenant:platform */ SELECT id FROM execution_nodes WHERE id IN (${ids.map(() => "?").join(", ")}) AND status != 'revoked'`)
    .bind(...ids)
    .all<{ id: string }>();
  const active = new Set(rows.results.map((row) => row.id.toLowerCase()));
  return json({ states: Object.fromEntries(ids.map((id) => [id, active.has(id) ? "active" : "removed"])) });
}

/** Compares two hex digests without stopping at the first difference. */
export function sameDigest(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

/**
 * GET /api/nodes/jobs/:id/source: the archive of exactly the job's commit, for the node running that job (L1). The
 * job's one-time token is the only authority; the GitHub access stays here and never reaches the node.
 */
export async function handlePublicNodeSource(request: Request, env: Env, jobId: string): Promise<Response> {
  if (!UUID.test(jobId)) return json({ error: "Nicht gefunden" }, 404);
  const raw = await env.CONFIG.get(sourceGrantKey(jobId));
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!raw || !/^[0-9a-f]{64}$/.test(token)) return json({ error: "Nicht gefunden" }, 404);
  const grant = JSON.parse(raw) as SourceGrant;
  if (!sameDigest(await digest(token), grant.tokenHash)) return json({ error: "Nicht gefunden" }, 404);
  const owner = grant.repo.split("/")[0] ?? "";
  const access = await githubToken(env, grant.tenantId, owner);
  const archive = await fetch(`https://api.github.com/repos/${grant.repo}/tarball/${grant.sha}`, {
    headers: { authorization: `Bearer ${access}`, accept: "application/vnd.github+json", "user-agent": "uguroezdamar-api", "x-github-api-version": "2022-11-28" },
  });
  if (!archive.ok || !archive.body) return json({ error: `GitHub antwortet mit ${archive.status}.` }, 502);
  return new Response(archive.body, { headers: { "content-type": "application/gzip", "cache-control": "no-store" } });
}

/** Owner-only enrollment and lifecycle routes. */
export async function handleNodes(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (!path.startsWith("/api/nodes")) return null;
  if (!caller.scopes.includes("organization:write")) return json({ error: "Nur der Owner darf lokale Nodes verwalten." }, 403);

  if (path === "/api/nodes" && request.method === "GET") {
    const rows = await env.DB.prepare(
      `SELECT id, name, project_id, status, capabilities_json, last_seen_at, created_at, revoked_at
       FROM execution_nodes WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100`,
    ).bind(caller.tenantId).all<{ id: string; name: string; project_id: string | null; status: string; capabilities_json: string; last_seen_at: number | null; created_at: number; revoked_at: number | null }>();
    return json({ environment: env.API_ENV === "production" ? "prod" : "dev", nodes: rows.results.map((row) => ({ id: row.id, name: row.name, projectId: row.project_id, status: row.status, capabilities: parseCapabilities(row.capabilities_json), lastSeenAt: row.last_seen_at, createdAt: row.created_at, revokedAt: row.revoked_at })) });
  }

  if (path === "/api/nodes/enrollments" && request.method === "POST") {
    const input = await parseBody(request);
    const name = typeof input?.name === "string" ? input.name.trim().slice(0, 100) : "";
    // Without a project the node serves every active project of the tenant (hybrid execution, local-developer-plan.md).
    const projectId = typeof input?.projectId === "string" && input.projectId ? input.projectId : null;
    if (!name || (projectId !== null && !PROJECT.test(projectId))) return json({ error: "Ein Name ist erforderlich; das Projekt ist optional." }, 400);
    if (projectId) {
      const project = await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, projectId).first();
      if (!project) return json({ error: "Projekt nicht gefunden." }, 404);
    }
    const code = randomCode();
    const id = crypto.randomUUID();
    const expiresAt = Math.floor(Date.now() / 1000) + 600;
    await env.DB.prepare("DELETE FROM node_enrollments WHERE tenant_id = ? AND consumed_at IS NULL").bind(caller.tenantId).run();
    await env.DB.prepare("INSERT INTO node_enrollments (id, tenant_id, name, project_id, code_hash, expires_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, caller.tenantId, name, projectId, await digest(code), expiresAt, caller.actor).run();
    await emit(env, { tenantId: caller.tenantId, projectId: projectId ?? undefined, type: "node_pairing_created", data: { enrollmentId: id, name, expiresAt, by: caller.actor } });
    return json({ id, code, name, projectId, expiresAt }, 201);
  }

  const match = path.match(/^\/api\/nodes\/([0-9a-f-]{36})$/i);
  if (match && request.method === "DELETE") {
    const id = match[1] ?? "";
    if (!UUID.test(id)) return json({ error: "Node nicht gefunden." }, 404);
    const row = await env.DB.prepare("SELECT project_id FROM execution_nodes WHERE tenant_id = ? AND id = ? AND status != 'revoked'").bind(caller.tenantId, id).first<{ project_id: string | null }>();
    if (!row) return json({ error: "Node nicht gefunden." }, 404);
    await env.DB.prepare("UPDATE execution_nodes SET status = 'revoked', revoked_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status != 'revoked'").bind(caller.tenantId, id).run();
    await env.NODE_SESSIONS?.get(nodeSessionName(id)).revoke();
    await emit(env, { tenantId: caller.tenantId, projectId: row.project_id ?? undefined, type: "node_revoked", data: { nodeId: id, by: caller.actor } });
    return json({ ok: true });
  }
  return json({ error: "Nicht gefunden" }, 404);
}

function parseCapabilities(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}
