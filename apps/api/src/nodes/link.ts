import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { digest, json, parseBody, tooManyAttempts, validEd25519Key } from "./routes.ts";

/**
 * Connecting a machine by approval in the browser (ADR 0042, addendum of 30.11.2026), in the manner of the OAuth
 * device authorization grant (RFC 8628):
 *
 *   1. The machine creates its key and asks for a link. It gets a secret `deviceCode` and a short `userCode`.
 *   2. It opens the portal with the user code. The signed-in owner sees the code and the machine's name and approves.
 *   3. The machine asks with its device code until the answer is there, then connects with its key.
 *
 * The approval is for the public key the request was made with, so nobody can swap in another machine afterwards.
 * Nothing secret travels through the browser: the user code only finds the request, it authorizes nothing.
 */
export const LINK_TTL_SECONDS = 10 * 60;
export const LINK_POLL_SECONDS = 3;
/** No vowels and nothing that reads like another character: the code is compared by eye. */
const USER_CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ23456789";
export const USER_CODE = /^[BCDFGHJKLMNPQRSTVWXZ2-9]{4}-[BCDFGHJKLMNPQRSTVWXZ2-9]{4}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROJECT = /^[a-z0-9-]{1,60}$/;

export function newUserCode(random: (size: number) => Uint8Array = (size) => crypto.getRandomValues(new Uint8Array(size))): string {
  const letters = [...random(8)].map((byte) => USER_CODE_ALPHABET[byte % USER_CODE_ALPHABET.length]);
  return `${letters.slice(0, 4).join("")}-${letters.slice(4).join("")}`;
}

function newDeviceCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A name a machine gives itself: shown to the owner as a claim, so only plain characters and a short length. */
function plain(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, max) : "";
}

interface LinkRow {
  id: string;
  user_code: string;
  node_id: string;
  public_key: string;
  claimed_name: string;
  claimed_platform: string | null;
  status: "pending" | "approved" | "denied" | "collected";
  tenant_id: string | null;
  expires_at: number;
  created_at: number;
}

/** POST /api/nodes/link, public: a machine asks to be connected. Answers with the two codes. */
export async function handlePublicNodeLinkStart(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!env.API_SERVICE_TOKEN) return json({ error: "Connecting machines is not available." }, 503);
  const input = await parseBody(request);
  const nodeId = typeof input?.nodeId === "string" && UUID.test(input.nodeId) ? input.nodeId : null;
  const publicKey = typeof input?.publicKey === "string" && /^[A-Za-z0-9_-]{40,256}$/.test(input.publicKey) ? input.publicKey : null;
  const name = plain(input?.name, 60);
  if (!nodeId || !publicKey || name.length < 1) return json({ error: "The request is incomplete." }, 400);
  if (await tooManyAttempts(request, env)) return json({ error: "Too many attempts. Wait a minute." }, 429);
  if (!(await validEd25519Key(publicKey))) return json({ error: "The machine's key is not valid." }, 400);

  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("/* tenant:platform */ DELETE FROM node_link_requests WHERE expires_at < ?").bind(now - 86_400).run();
  const deviceCode = newDeviceCode();
  // A short code can collide with one that is still open: try a few times, then give up.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const userCode = newUserCode();
    try {
      await env.DB.prepare(
        "/* tenant:platform */ INSERT INTO node_link_requests (id, device_code_hash, user_code, node_id, public_key, claimed_name, claimed_platform, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ).bind(crypto.randomUUID(), await digest(deviceCode), userCode, nodeId, publicKey, name, plain(input?.platform, 20) || null, now + LINK_TTL_SECONDS).run();
      return json({ deviceCode, userCode, expiresIn: LINK_TTL_SECONDS, interval: LINK_POLL_SECONDS }, 201);
    } catch {
      // Unique user code taken: next try.
    }
  }
  return json({ error: "No code could be created. Try again." }, 503);
}

/**
 * POST /api/nodes/link/poll, public: the machine asks whether the owner has decided. The device code is the only
 * authority here; it is long and random, so there is nothing to guess. An approval is handed out once.
 */
export async function handlePublicNodeLinkPoll(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const input = await parseBody(request);
  const deviceCode = typeof input?.deviceCode === "string" && /^[A-Za-z0-9_-]{40,48}$/.test(input.deviceCode) ? input.deviceCode : null;
  if (!deviceCode) return json({ status: "expired" }, 400);
  const hash = await digest(deviceCode);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare("/* tenant:platform */ SELECT id, node_id, claimed_name, status, expires_at FROM node_link_requests WHERE device_code_hash = ?")
    .bind(hash).first<Pick<LinkRow, "id" | "node_id" | "claimed_name" | "status" | "expires_at">>();
  if (!row || row.status === "collected" || (row.status === "pending" && row.expires_at <= now)) return json({ status: "expired" }, 400);
  if (row.status === "pending") return json({ status: "pending" });
  if (row.status === "denied") return json({ status: "denied" });
  const collected = await env.DB.prepare("/* tenant:platform */ UPDATE node_link_requests SET status = 'collected' WHERE id = ? AND status = 'approved'").bind(row.id).run();
  if (!collected.meta.changes) return json({ status: "expired" }, 400);
  const node = await env.DB.prepare("/* tenant:platform */ SELECT name FROM execution_nodes WHERE id = ?").bind(row.node_id).first<{ name: string }>();
  return json({ status: "approved", nodeId: row.node_id, name: node?.name ?? row.claimed_name });
}

function view(row: LinkRow, now: number) {
  return {
    userCode: row.user_code,
    name: row.claimed_name,
    platform: row.claimed_platform,
    status: row.status === "pending" && row.expires_at <= now ? "expired" : row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

/**
 * The owner's side: GET /api/nodes/links/:userCode shows the request, POST …/approve and …/deny decide it. All three
 * need organization:write, which the portal grants only to the owner.
 */
export async function handleNodeLinks(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  const match = path.match(/^\/api\/nodes\/links\/([A-Z0-9-]{9})(\/approve|\/deny)?$/);
  if (!match) return null;
  if (!caller.scopes.includes("organization:write")) return json({ error: "Only the owner can connect machines." }, 403);
  const userCode = match[1] ?? "";
  if (!USER_CODE.test(userCode)) return json({ error: "This is not a valid code." }, 400);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    "/* tenant:platform */ SELECT id, user_code, node_id, public_key, claimed_name, claimed_platform, status, tenant_id, expires_at, created_at FROM node_link_requests WHERE user_code = ?",
  ).bind(userCode).first<LinkRow>();
  // A request another tenant already decided is none of this caller's business.
  if (!row || (row.tenant_id && row.tenant_id !== caller.tenantId)) return json({ error: "No machine is waiting with this code. Start again on the machine." }, 404);

  const action = match[2];
  if (!action) return request.method === "GET" ? json(view(row, now)) : json({ error: "Method not allowed" }, 405);
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (row.status !== "pending" || row.expires_at <= now) return json({ error: "This request is no longer open. Start again on the machine." }, 409);

  if (action === "/deny") {
    await env.DB.prepare("/* tenant:platform */ UPDATE node_link_requests SET status = 'denied', tenant_id = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'")
      .bind(caller.tenantId, caller.actor, now, row.id).run();
    return json({ ...view(row, now), status: "denied" });
  }

  const input = (await parseBody(request)) ?? {};
  const name = plain(input.name, 60) || row.claimed_name;
  const projectId = typeof input.projectId === "string" && input.projectId ? input.projectId : null;
  if (projectId) {
    const project = PROJECT.test(projectId) ? await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, projectId).first() : null;
    if (!project) return json({ error: "Project not found." }, 400);
  }
  // First the decision, so two clicks cannot both create a machine; then the machine itself.
  const decided = await env.DB.prepare("/* tenant:platform */ UPDATE node_link_requests SET status = 'approved', tenant_id = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending' AND expires_at > ?")
    .bind(caller.tenantId, caller.actor, now, row.id, now).run();
  if (!decided.meta.changes) return json({ error: "This request is no longer open. Start again on the machine." }, 409);
  const enrollmentId = crypto.randomUUID();
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO node_enrollments (id, tenant_id, name, project_id, code_hash, expires_at, consumed_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(enrollmentId, caller.tenantId, name, projectId, `link:${row.id}`, row.expires_at, now, caller.actor),
      env.DB.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, project_id, public_key) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(row.node_id, caller.tenantId, enrollmentId, name, projectId, row.public_key),
    ]);
  } catch {
    await env.DB.prepare("/* tenant:platform */ UPDATE node_link_requests SET status = 'denied' WHERE id = ?").bind(row.id).run();
    return json({ error: "The machine could not be registered. Start again on the machine." }, 409);
  }
  await emit(env, { tenantId: caller.tenantId, projectId: projectId ?? undefined, type: "node_registered", data: { nodeId: row.node_id, name, by: caller.actor, way: "browser" } }).catch(() => undefined);
  return json({ ...view(row, now), status: "approved", name, nodeId: row.node_id });
}
