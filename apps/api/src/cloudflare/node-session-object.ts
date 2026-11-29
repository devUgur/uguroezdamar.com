import { DurableObject } from "cloudflare:workers";
import type { NodeSessionPort } from "../nodes/port.ts";
import type { CloudflareBindings } from "./platform.ts";

const MAX_MESSAGE_BYTES = 8_192;
/** The node sends a heartbeat every 4 minutes (tooling/cli node.ts); three missed ones end the session. */
const HEARTBEAT_TIMEOUT_MS = 12 * 60_000;
const encoder = new TextEncoder();

interface Attachment {
  nodeId: string;
  tenantId: string;
  sessionId: string;
  challenge: string;
  authenticated: boolean;
}

/** A presence-only, hibernatable WebSocket actor. It never accepts or executes task payloads. */
export class NodeSession extends DurableObject<CloudflareBindings> implements NodeSessionPort {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const nodeId = url.searchParams.get("nodeId") ?? "";
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket" || !/^[0-9a-f-]{36}$/i.test(nodeId)) {
      return new Response("Not found", { status: 404 });
    }
    // The node id is the only thing the device names; its row says which tenant it belongs to.
    const node = await this.env.DB.prepare("/* tenant:platform */ SELECT tenant_id, status FROM execution_nodes WHERE id = ?")
      .bind(nodeId).first<{ tenant_id: string; status: string }>();
    if (!node || node.status === "revoked") return new Response("Not found", { status: 404 });

    // One live connection per node. Closing older sockets prevents concurrent heartbeat races.
    for (const socket of this.ctx.getWebSockets()) socket.close(1012, "reconnecting");
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const challenge = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const sessionId = crypto.randomUUID();
    const window = Math.floor(Date.now() / 60_000);
    const limit = await this.ctx.storage.get<{ window: number; count: number }>("connect_rate");
    const count = limit?.window === window ? limit.count + 1 : 1;
    if (count > 30) return new Response("Too many connections", { status: 429 });
    await this.ctx.storage.put("connect_rate", { window, count });
    server.serializeAttachment({ nodeId, tenantId: node.tenant_id, sessionId, challenge, authenticated: false } satisfies Attachment);
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ type: "challenge", challenge }));
    await this.ctx.storage.setAlarm(Date.now() + 15_000);
    return new Response(null, { status: 101, webSocket: client });
  }

  async revoke(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    for (const socket of this.ctx.getWebSockets()) {
      try { socket.send(JSON.stringify({ type: "revoked" })); } catch { /* closed concurrently */ }
      socket.close(1008, "revoked");
    }
  }

  async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const attachment = socket.deserializeAttachment() as Attachment | null;
    if (!attachment || byteLength(raw) > MAX_MESSAGE_BYTES) {
      socket.close(1008, "invalid message");
      return;
    }
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)) as Record<string, unknown>;
    } catch {
      socket.close(1008, "invalid message");
      return;
    }

    if (!attachment.authenticated) {
      await this.authenticate(socket, attachment, message);
      return;
    }
    if (message.type !== "heartbeat") {
      socket.close(1008, "unsupported message");
      return;
    }
    const capabilities = safeCapabilities(message.capabilities);
    if (!capabilities) {
      socket.close(1008, "invalid capabilities");
      return;
    }
    const updated = await this.env.DB.prepare(
      "UPDATE execution_nodes SET capabilities_json = ?, last_seen_at = unixepoch() WHERE tenant_id = ? AND id = ? AND active_session_id = ? AND status = 'online'",
    ).bind(JSON.stringify(capabilities), attachment.tenantId, attachment.nodeId, attachment.sessionId).run();
    if (updated.meta.changes !== 1) {
      socket.close(1008, "revoked");
      return;
    }
    await this.ctx.storage.setAlarm(Date.now() + HEARTBEAT_TIMEOUT_MS);
    socket.send(JSON.stringify({ type: "heartbeat_ack" }));
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    const attachment = socket.deserializeAttachment() as Attachment | null;
    if (!attachment?.authenticated) return;
    const updated = await this.env.DB.prepare(
      "UPDATE execution_nodes SET status = 'offline', active_session_id = NULL WHERE tenant_id = ? AND id = ? AND active_session_id = ? AND status = 'online'",
    ).bind(attachment.tenantId, attachment.nodeId, attachment.sessionId).run();
    if (updated.meta.changes === 1) await this.ctx.storage.deleteAlarm();
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    await this.webSocketClose(socket);
  }

  private async authenticate(socket: WebSocket, attachment: Attachment, message: Record<string, unknown>): Promise<void> {
    if (message.type !== "authenticate" || typeof message.signature !== "string" || !/^[A-Za-z0-9_-]{80,100}$/.test(message.signature)) {
      socket.close(1008, "authentication required");
      return;
    }
    const node = await this.env.DB.prepare("SELECT public_key, status FROM execution_nodes WHERE tenant_id = ? AND id = ?")
      .bind(attachment.tenantId, attachment.nodeId).first<{ public_key: string; status: string }>();
    if (!node || node.status === "revoked") {
      socket.close(1008, "revoked");
      return;
    }
    try {
      const publicBytes = fromBase64url(node.public_key);
      const signature = fromBase64url(message.signature);
      const key = await crypto.subtle.importKey("spki", publicBytes, { name: "Ed25519" }, false, ["verify"]);
      const valid = await crypto.subtle.verify("Ed25519", key, signature, encoder.encode(`ugur-node-v1:${attachment.nodeId}:${attachment.challenge}`));
      if (!valid) throw new Error("invalid signature");
    } catch {
      socket.close(1008, "authentication failed");
      return;
    }
    const updated = await this.env.DB.prepare(
      "UPDATE execution_nodes SET status = 'online', active_session_id = ?, last_seen_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status != 'revoked'",
    ).bind(attachment.sessionId, attachment.tenantId, attachment.nodeId).run();
    if (updated.meta.changes !== 1) {
      socket.close(1008, "revoked");
      return;
    }
    socket.serializeAttachment({ ...attachment, authenticated: true } satisfies Attachment);
    await this.ctx.storage.setAlarm(Date.now() + HEARTBEAT_TIMEOUT_MS);
    socket.send(JSON.stringify({ type: "authenticated" }));
  }

  async alarm(): Promise<void> {
    // Closing from this side does not always reach webSocketClose, so the node is marked offline here as well.
    for (const socket of this.ctx.getWebSockets()) {
      await this.webSocketClose(socket);
      socket.close(1001, "heartbeat timeout");
    }
  }
}

function byteLength(value: string | ArrayBuffer): number {
  return typeof value === "string" ? encoder.encode(value).byteLength : value.byteLength;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

function safeCapabilities(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const caps = value as Record<string, unknown>;
  const host = caps.host && typeof caps.host === "object" && !Array.isArray(caps.host) ? caps.host as Record<string, unknown> : null;
  const containers = caps.containers && typeof caps.containers === "object" && !Array.isArray(caps.containers) ? caps.containers as Record<string, unknown> : null;
  if (!host || !containers || typeof containers.available !== "boolean") return null;
  const gpus = Array.isArray(caps.gpus) ? caps.gpus.filter((item): item is string => typeof item === "string").slice(0, 16).map((item) => item.slice(0, 160)) : [];
  const providers = Array.isArray(caps.localModelServices) ? caps.localModelServices.slice(0, 2).flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const service = item as Record<string, unknown>;
    const name = service.name === "Ollama" || service.name === "LM Studio" ? service.name : null;
    if (!name) return [];
    const models = Array.isArray(service.models) ? service.models.filter((model): model is string => typeof model === "string").slice(0, 25).map((model) => model.slice(0, 160)) : [];
    return [{ name, models }];
  }) : [];
  return {
    host: {
      platform: typeof host.platform === "string" ? host.platform.slice(0, 40) : "unknown",
      architecture: typeof host.architecture === "string" ? host.architecture.slice(0, 40) : "unknown",
      logicalCpus: finite(host.logicalCpus, 1024),
      memoryBytes: finite(host.memoryBytes, 2 ** 53 - 1),
      freeMemoryBytes: finite(host.freeMemoryBytes, 2 ** 53 - 1),
    },
    containers: { available: containers.available, rootless: containers.rootless === true },
    gpus,
    localModelServices: providers,
  };
}

function finite(value: unknown, max: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
}
