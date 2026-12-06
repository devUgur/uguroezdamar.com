import type { Env } from "../env.ts";
import type { BackgroundPort } from "../platform/ports.ts";
import { wakeAutopilot } from "../work/wake.ts";
import { processDelivery, receive } from "./inbox.ts";

/**
 * GitHub webhook receiver (ADR 0032). The one thing it must never do is trust a request that is not
 * from GitHub: the signature (HMAC-SHA256 over the raw body with the shared secret) is checked first, in
 * constant time, and a missing secret rejects everything. Then the delivery goes into the inbox (github/inbox.ts,
 * ADR 0062, H1) and GitHub gets its answer at once; the work (events/index.ts) runs afterwards, and a failure is
 * tried again by the cron instead of being lost. A delivery seen before is not processed twice.
 */
const encoder = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** True when `signature` ("sha256=<hex>") is the HMAC of `body` under `secret`. */
export async function validSignature(secret: string, body: string, signature: string | null): Promise<boolean> {
  const match = signature?.match(/^sha256=([0-9a-f]{64})$/);
  if (!match) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, encoder.encode(body)));
  const given = match[1] ?? "";
  const [a, b] = await Promise.all([crypto.subtle.digest("SHA-256", encoder.encode(expected)), crypto.subtle.digest("SHA-256", encoder.encode(given))]);
  return crypto.subtle.timingSafeEqual(a, b);
}

export async function handleGithubWebhook(request: Request, env: Env, background?: BackgroundPort): Promise<Response> {
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (request.method !== "POST") return reply(405, { error: "POST erwartet" });
  if (!env.AGENT_GH_WEBHOOK_SECRET) return reply(503, { error: "Webhook ist nicht eingerichtet" });

  const body = await request.text();
  if (!(await validSignature(env.AGENT_GH_WEBHOOK_SECRET, body, request.headers.get("x-hub-signature-256")))) {
    return reply(401, { error: "Signatur ungültig" });
  }
  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== "object") throw new Error("not an object");
    payload = parsed as Record<string, unknown>;
  } catch {
    return reply(400, { error: "Kein gültiges JSON" });
  }
  const event = request.headers.get("x-github-event") ?? "unknown";
  if (event === "ping") return reply(200, { ok: true });

  // GitHub always sends a delivery id; without one the delivery is still kept, only not guarded against a repeat.
  const delivery = (request.headers.get("x-github-delivery") ?? "").slice(0, 80) || crypto.randomUUID();
  const received = await receive(env, delivery, event, payload);
  // Done before: a repeat changes nothing. Failed before: GitHub's "Redeliver" processes it again now.
  if (received.state !== "new" && received.state !== "failed" && received.state !== "received") return reply(200, { ok: true, duplicate: true, delivery, state: received.state });

  const work = processDelivery(env, delivery)
    .catch((error: unknown) => console.error("[github] delivery not processed", delivery, error instanceof Error ? error.message : error))
    // A merge that closed a ticket is an event for the project's autopilot (masterplan R2).
    .then(() => wakeAutopilot(env));
  if (background?.waitUntil) background.waitUntil(work);
  else void work;
  return reply(202, { ok: true, delivery, queued: true });
}
