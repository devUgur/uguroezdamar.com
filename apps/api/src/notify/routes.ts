import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { ownerInbox } from "./inbox.ts";
import { answerCard, listSubscriptions, PushError, subscribe, testPush, unsubscribe, vapidKeys } from "./push.ts";

/**
 * The decision inbox and its push channel over HTTP (PL6):
 * - GET    /api/inbox                 every card that waits on Ugur
 * - POST   /api/inbox/answer          { cardId, answer }: answer an open question or decide an approval (the notification's buttons)
 * - GET    /api/push                  { publicKey, subscriptions }: the VAPID key for the browser and who gets pushes
 * - POST   /api/push/subscriptions    a browser's PushSubscription as JSON
 * - DELETE /api/push/subscriptions    { endpoint }
 * - POST   /api/push/test             a test message to every browser
 */
function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function body<T>(request: Request): Promise<T> {
  return (await request.json().catch(() => ({}))) as T;
}

export async function handleNotify(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (!path.startsWith("/api/inbox") && !path.startsWith("/api/push")) return null;
  const method = request.method;
  try {
    if (path === "/api/inbox" && method === "GET") return json(await ownerInbox(env, caller.tenantId));
    if (path === "/api/inbox/answer" && method === "POST") {
      const input = await body<{ cardId?: unknown; answer?: unknown }>(request);
      return json(await answerCard(env, caller, input.cardId, input.answer));
    }
    if (path === "/api/push" && method === "GET") {
      const keys = await vapidKeys(env);
      return json({ publicKey: keys?.publicKey ?? null, subscriptions: await listSubscriptions(env, caller.tenantId) });
    }
    if (path === "/api/push/subscriptions" && method === "POST") return json(await subscribe(env, caller, await body(request)), 201);
    if (path === "/api/push/subscriptions" && method === "DELETE") return json(await unsubscribe(env, caller, (await body<{ endpoint?: unknown }>(request)).endpoint));
    if (path === "/api/push/test" && method === "POST") return json({ sent: await testPush(env, caller.tenantId) });
  } catch (error) {
    if (error instanceof PushError) return json({ error: error.message }, error.status);
    throw error;
  }
  return null;
}
