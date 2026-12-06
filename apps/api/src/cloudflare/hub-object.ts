import { DurableObject } from "cloudflare:workers";
import { SET_LIVE_VIEWERS } from "../live/presence.ts";
import type { CloudflareBindings } from "./platform.ts";

const TICKET_TTL_MS = 60_000;

/**
 * One instance per tenant (`hubObjectName`: the owner's is "main") fans the tenant's events out to its open
 * browsers. Uses the WebSocket hibernation API, so idle connections cost nothing.
 *
 * Browsers cannot send headers on a WebSocket, so they first fetch a one-time ticket with their
 * credentials (POST /api/live-ticket) and open /api/live?ticket=… with it. The ticket names the tenant, so the
 * Worker finds this object (live/ticket.ts); the secret lives 60 s in this object's storage and is consumed on use.
 * No long-lived token ever appears in a URL.
 */
export class LiveHub extends DurableObject<CloudflareBindings> {
  constructor(ctx: DurableObjectState, bindings: CloudflareBindings) {
    super(ctx, bindings);
    // "ping" → "pong" without waking the object: the heartbeat no longer counts as a Durable Object request.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async issueTicket(): Promise<string> {
    const ticket = crypto.randomUUID();
    await this.ctx.storage.put(`ticket:${ticket}`, Date.now() + TICKET_TTL_MS);
    return ticket;
  }

  private async redeem(ticket: string | null): Promise<boolean> {
    if (!ticket) return false;
    const key = `ticket:${ticket}`;
    const expires = await this.ctx.storage.get<number>(key);
    if (expires === undefined) return false;
    await this.ctx.storage.delete(key);
    return expires > Date.now();
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade") !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }
    if (!(await this.redeem(new URL(request.url).searchParams.get("ticket")))) {
      return new Response("Ticket ungültig oder abgelaufen", { status: 401 });
    }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ office: false });
    pair[1].send(JSON.stringify({ type: "hello", ts: Date.now() }));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  broadcast(message: string): number {
    let delivered = 0;
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
        delivered += 1;
      } catch {
        // A closed socket is removed by the runtime; nothing to do.
      }
    }
    return delivered;
  }

  override webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    const text = typeof message === "string" ? message : new TextDecoder().decode(message);
    if (text === "ping") {
      socket.send("pong");
      return;
    }
    if (text === "subscribe:office") {
      const attachment = socket.deserializeAttachment() as { office?: boolean } | null;
      if (!attachment?.office) {
        socket.serializeAttachment({ office: true });
        void this.syncOfficeViewers().catch((error) => console.error("office viewer registration failed", error));
      }
    } else if (text === "unsubscribe:office") {
      const attachment = socket.deserializeAttachment() as { office?: boolean } | null;
      if (attachment?.office) {
        socket.serializeAttachment({ office: false });
        void this.syncOfficeViewers().catch((error) => console.error("office viewer removal failed", error));
      }
    }
  }

  override webSocketClose(socket: WebSocket, code: number): void {
    const attachment = socket.deserializeAttachment() as { office?: boolean } | null;
    const validCloseCode = code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code);
    if (validCloseCode) socket.close(code, "closed");
    else socket.close();
    if (attachment?.office) {
      void this.syncOfficeViewers(socket).catch((error) => console.error("office viewer removal failed", error));
    }
  }

  /** Writes the open connections to D1 (migration 0029): senders read it there instead of calling this object. */
  private async syncOfficeViewers(excluded?: WebSocket): Promise<void> {
    const sockets = this.ctx.getWebSockets().filter((socket) => socket !== excluded);
    const office = sockets.filter((socket) => (socket.deserializeAttachment() as { office?: boolean } | null)?.office).length;
    await this.env.DB.prepare(SET_LIVE_VIEWERS).bind(this.ctx.id.name ?? "main", sockets.length, office).run();
  }
}
