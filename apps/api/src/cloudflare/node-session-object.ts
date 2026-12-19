import { DurableObject } from "cloudflare:workers";
import { emit } from "../events.ts";
import type { StepResult } from "../workstation/port.ts";
import { localAskDelta, localAskFinished, localAskLost, localAskProgress, localAskTranscript, reconcileLocalAsk } from "../nodes/ask.ts";
import { localImplementationDelta, localImplementationFinished, localImplementationLost, localImplementationProgress, localImplementationTranscript, machineFree, reconcileLocalImplementation } from "../nodes/implement.ts";
import { type AskJob, askResult, type ChangedFile, type ImplementJob, type ImplementResult, type NodeJob, type NodeJobResult, type NodeSessionPort, offeredCoders, safeAccounts, safeClis, safeCoders, safeJobs } from "../nodes/port.ts";
import { platformFrom } from "./platform.ts";
import type { CloudflareBindings } from "./platform.ts";

const MAX_MESSAGE_BYTES = 8_192;
/** A result carries output tails and, for an implementation, the changed files; below the 1 MiB a WebSocket message may have. */
const MAX_RESULT_BYTES = 960 * 1024;
/** The node sends a heartbeat every 4 minutes (tooling/cli node.ts); three missed ones end the session. */
const HEARTBEAT_TIMEOUT_MS = 12 * 60_000;
/** How long a node may be away (a deploy, a short network loss) before its job is given back. */
const AWAY_GRACE_MS = 2 * 60_000;
const LAST_BEAT = "last_beat";
const AWAY = "away_node";
/** What the machine last said about itself, without what changes with every beat. */
const SHOWN = "shown_capabilities";
const encoder = new TextEncoder();

interface Attachment {
  nodeId: string;
  tenantId: string;
  sessionId: string;
  challenge: string;
  authenticated: boolean;
}

interface Waiting {
  resolve: (result: NodeJobResult | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * The hibernatable WebSocket of one node. It holds presence and, since L1, carries check jobs to the node: run()
 * sends one and waits for its result. While a job waits, the object stays in memory, so the promise survives.
 */
export class NodeSession extends DurableObject<CloudflareBindings> implements NodeSessionPort {
  private readonly waiting = new Map<string, Waiting>();

  async run(job: NodeJob): Promise<NodeJobResult | null> {
    const socket = this.ctx.getWebSockets().find((candidate) => (candidate.deserializeAttachment() as Attachment | null)?.authenticated);
    if (!socket) return null;
    return new Promise<NodeJobResult | null>((resolve) => {
      // A little longer than the node's own limit, so its timeout result still arrives.
      const timer = setTimeout(() => {
        this.waiting.delete(job.id);
        resolve(null);
      }, (job.maxSeconds + 30) * 1000);
      this.waiting.set(job.id, { resolve, timer });
      try {
        socket.send(JSON.stringify({ type: "job", job }));
      } catch {
        clearTimeout(timer);
        this.waiting.delete(job.id);
        resolve(null);
      }
    });
  }

  async dispatch(job: ImplementJob | AskJob): Promise<boolean> {
    const socket = this.ctx.getWebSockets().find((candidate) => (candidate.deserializeAttachment() as Attachment | null)?.authenticated);
    if (!socket) return false;
    try {
      // The message is named after the job's kind: "implement" or "ask". A node gets "ask" only when it said it takes it.
      socket.send(JSON.stringify({ type: job.kind, job }));
      return true;
    } catch {
      return false;
    }
  }

  private settle(id: string, result: NodeJobResult | null): void {
    const waiting = this.waiting.get(id);
    if (!waiting) return;
    clearTimeout(waiting.timer);
    this.waiting.delete(id);
    waiting.resolve(result);
  }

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

    // One live connection per node. Closing older sockets prevents concurrent heartbeat races. The code tells the
    // older process that another one took over, so it stops instead of taking the connection back (4001, node CLI).
    for (const socket of this.ctx.getWebSockets()) socket.close(4001, "replaced");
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
    if (!attachment || byteLength(raw) > (attachment.authenticated ? MAX_RESULT_BYTES : MAX_MESSAGE_BYTES)) {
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
    if (message.type === "implement_result") {
      const result = implementResult(message.result);
      // The core checks that this job is pending for exactly this node and tenant (nodes/implement.ts).
      if (result) await localImplementationFinished(platformFrom(this.env), attachment.tenantId, attachment.nodeId, result);
      return;
    }
    if (message.type === "ask_result") {
      const result = askResult(message.result);
      // As for an implementation: only an answer to a question that is open for exactly this node and tenant counts (nodes/ask.ts).
      if (result) await localAskFinished(platformFrom(this.env), attachment.tenantId, attachment.nodeId, result);
      return;
    }
    // Progress, transcript and live text are the same messages for both kinds of job; a node has one job, so whichever
    // kind is open for it takes them.
    if (message.type === "job_progress") {
      if (typeof message.id === "string" && typeof message.phase === "string") {
        const progress = { id: message.id, phase: message.phase };
        if (!(await localImplementationProgress(platformFrom(this.env), attachment.tenantId, attachment.nodeId, progress))) await localAskProgress(platformFrom(this.env), attachment.tenantId, attachment.nodeId, progress);
      }
      return;
    }
    // The coder's transcript and its live text (ADR 0049); the core checks that the job is open for this node.
    if (message.type === "job_transcript") {
      if (typeof message.id === "string") {
        const transcript = { id: message.id, items: message.items };
        if (!(await localImplementationTranscript(platformFrom(this.env), attachment.tenantId, attachment.nodeId, transcript))) await localAskTranscript(platformFrom(this.env), attachment.tenantId, attachment.nodeId, transcript);
      }
      return;
    }
    if (message.type === "job_delta") {
      if (typeof message.id === "string" && typeof message.text === "string") {
        const delta = { id: message.id, text: message.text };
        if (!(await localImplementationDelta(platformFrom(this.env), attachment.tenantId, attachment.nodeId, delta))) await localAskDelta(platformFrom(this.env), attachment.tenantId, attachment.nodeId, delta);
      }
      return;
    }
    if (message.type === "job_result") {
      const result = jobResult(message.result);
      // Only a job this object sent and still waits for; anything else is dropped, not trusted.
      if (result && this.waiting.has(result.id)) this.settle(result.id, result);
      return;
    }
    if (message.type !== "heartbeat") {
      socket.close(1008, "unsupported message");
      return;
    }
    if (byteLength(raw) > MAX_MESSAGE_BYTES) {
      socket.close(1008, "invalid message");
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
    await this.ctx.storage.put(LAST_BEAT, Date.now());
    await this.ctx.storage.setAlarm(Date.now() + HEARTBEAT_TIMEOUT_MS);
    socket.send(JSON.stringify({ type: "heartbeat_ack" }));
    // What the Office shows of this machine changed (Docker started, a CLI signed in): tell it, so nobody reloads to
    // find out. Free memory changes with every beat and says nothing about readiness.
    const shown = JSON.stringify({ ...capabilities, host: { ...(capabilities.host as Record<string, unknown>), freeMemoryBytes: null } });
    if ((await this.ctx.storage.get<string>(SHOWN)) !== shown) {
      await this.ctx.storage.put(SHOWN, shown);
      await this.announce(attachment, "node_updated");
    }
    // A node that reports its job (newer CLI) is compared with what it was given: a restarted process has lost it.
    if (Object.hasOwn(message, "job")) {
      const reported = typeof message.job === "string" ? message.job : null;
      if (!(await reconcileLocalImplementation(platformFrom(this.env), attachment.tenantId, attachment.nodeId, reported))) await reconcileLocalAsk(platformFrom(this.env), attachment.tenantId, attachment.nodeId, reported);
    }
    // The machine is here and has said what it can do: a ticket that waited for it may start (ADR 0055).
    await machineFree(platformFrom(this.env), attachment.tenantId);
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    // A node that goes away cannot finish its jobs; their callers fall back to another way.
    for (const id of [...this.waiting.keys()]) this.settle(id, null);
    const attachment = socket.deserializeAttachment() as Attachment | null;
    if (!attachment?.authenticated) return;
    const updated = await this.env.DB.prepare(
      "UPDATE execution_nodes SET status = 'offline', active_session_id = NULL WHERE tenant_id = ? AND id = ? AND active_session_id = ? AND status = 'online'",
    ).bind(attachment.tenantId, attachment.nodeId, attachment.sessionId).run();
    if (updated.meta.changes === 1) {
      // The node may come back in a moment. If it stays away, the alarm gives its job back (alarm()).
      await this.ctx.storage.put(AWAY, { tenantId: attachment.tenantId, nodeId: attachment.nodeId });
      await this.ctx.storage.setAlarm(Date.now() + AWAY_GRACE_MS);
      await this.announce(attachment, "node_offline");
    }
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
    await this.announce(attachment, "node_online");
    await this.ctx.storage.delete(AWAY);
    await this.ctx.storage.put(LAST_BEAT, Date.now());
    await this.ctx.storage.setAlarm(Date.now() + HEARTBEAT_TIMEOUT_MS);
    // features: what this API accepts beyond the base contract; a node sends a transcript only when it is listed.
    socket.send(JSON.stringify({ type: "authenticated", features: ["transcript"] }));
  }

  /**
   * Tells the Office that a machine came or went, so it loads the seats again instead of asking in intervals
   * (work/seats.ts). A failure here must never disturb the connection itself.
   */
  private async announce(attachment: Attachment, type: "node_online" | "node_offline" | "node_updated"): Promise<void> {
    try {
      await emit(platformFrom(this.env), { tenantId: attachment.tenantId, type, data: { nodeId: attachment.nodeId, seatId: `node:${attachment.nodeId}` } });
    } catch (error) {
      console.error("node presence event failed", error instanceof Error ? error.message : error);
    }
  }

  async alarm(): Promise<void> {
    const authenticated = () => this.ctx.getWebSockets().some((socket) => (socket.deserializeAttachment() as Attachment | null)?.authenticated);
    const lastBeat = (await this.ctx.storage.get<number>(LAST_BEAT)) ?? 0;
    if (authenticated() && Date.now() - lastBeat < HEARTBEAT_TIMEOUT_MS) {
      // An earlier alarm (the grace of a connection that was replaced) fired while the node is well: keep watching it.
      await this.ctx.storage.setAlarm(lastBeat + HEARTBEAT_TIMEOUT_MS);
    } else {
      // Closing from this side does not always reach webSocketClose, so the node is marked offline here as well.
      for (const socket of this.ctx.getWebSockets()) {
        await this.webSocketClose(socket);
        socket.close(1001, "heartbeat timeout");
      }
    }
    const away = await this.ctx.storage.get<{ tenantId: string; nodeId: string }>(AWAY);
    if (away && !authenticated()) {
      await this.ctx.storage.delete(AWAY);
      const lost = await localImplementationLost(platformFrom(this.env), away.tenantId, away.nodeId, "Der Rechner ist nicht mehr verbunden.");
      if (!lost) await localAskLost(platformFrom(this.env), away.tenantId, away.nodeId, "Der Rechner ist nicht mehr verbunden.");
    }
  }
}

/** An implementation result cut to the contract; null when it does not fit. */
function implementResult(value: unknown): ImplementResult | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || typeof raw.ok !== "boolean" || !Array.isArray(raw.files)) return null;
  const files: ChangedFile[] = raw.files.slice(0, 41).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const file = item as Record<string, unknown>;
    if (typeof file.path !== "string") return [];
    return [file.delete === true ? { path: file.path, delete: true } : { path: file.path, content: typeof file.content === "string" ? file.content : undefined }];
  });
  const verify = raw.verify && typeof raw.verify === "object" ? raw.verify as Record<string, unknown> : {};
  const state = verify.state === "passed" || verify.state === "failed" ? verify.state : "no_check";
  const checked = jobResult({ id: raw.id, ok: true, steps: Array.isArray(verify.steps) ? verify.steps : [] });
  return {
    id: raw.id,
    ok: raw.ok,
    summary: typeof raw.summary === "string" ? raw.summary.slice(-12_000) : "",
    files,
    // A "passed" needs every reported step green; anything else is not evidence.
    verify: { state: state === "passed" && checked && checked.steps.length > 0 && checked.ok ? "passed" : state === "passed" ? "failed" : state, steps: checked?.steps ?? [] },
    durationMs: typeof raw.durationMs === "number" ? raw.durationMs : 0,
    ...(raw.reason === "limit" || raw.reason === "auth" ? { reason: raw.reason } : {}),
  };
}

/** A job result as the node sent it, cut to the contract; null when it does not fit. */
function jobResult(value: unknown): NodeJobResult | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || typeof raw.ok !== "boolean" || !Array.isArray(raw.steps)) return null;
  const steps: StepResult[] = raw.steps.slice(0, 4).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const step = item as Record<string, unknown>;
    if (typeof step.name !== "string" || typeof step.exitCode !== "number") return [];
    return [{
      name: step.name.slice(0, 20),
      command: typeof step.command === "string" ? step.command.slice(0, 200) : "",
      exitCode: step.exitCode,
      durationMs: typeof step.durationMs === "number" ? step.durationMs : 0,
      output: typeof step.output === "string" ? step.output.slice(-20_000) : "",
      truncated: step.truncated === true,
    }];
  });
  return {
    id: raw.id,
    ok: raw.ok && steps.every((step) => step.exitCode === 0),
    failedAt: typeof raw.failedAt === "string" ? raw.failedAt.slice(0, 20) : null,
    steps,
    durationMs: typeof raw.durationMs === "number" ? raw.durationMs : 0,
  };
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
      // The computer's own name: it tells two machines apart, and shows when one computer was paired twice.
      name: typeof host.name === "string" && host.name.trim() ? host.name.trim().slice(0, 80) : null,
      platform: typeof host.platform === "string" ? host.platform.slice(0, 40) : "unknown",
      architecture: typeof host.architecture === "string" ? host.architecture.slice(0, 40) : "unknown",
      logicalCpus: finite(host.logicalCpus, 1024),
      memoryBytes: finite(host.memoryBytes, 2 ** 53 - 1),
      freeMemoryBytes: finite(host.freeMemoryBytes, 2 ** 53 - 1),
    },
    containers: { available: containers.available, rootless: containers.rootless === true },
    gpus,
    localModelServices: providers,
    // The plans the node can work with as the developer (L3): only known names, a local model only with its server.
    coders: offeredCoders(safeCoders(caps.coders), providers),
    clis: safeClis(caps.clis),
    // Which account stands behind each sign-in: the owner's own name for it, never a credential (ADR 0057).
    accounts: safeAccounts(caps.accounts),
    // What the agent can be asked to do beyond check jobs; missing from agents that only implement (nodes/port.ts).
    ...(Array.isArray(caps.jobs) ? { jobs: safeJobs(caps.jobs) } : {}),
  };
}

function finite(value: unknown, max: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
}
