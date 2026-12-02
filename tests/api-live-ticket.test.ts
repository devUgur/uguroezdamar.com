import { timingSafeEqual } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import api from "../apps/api/src/index.ts";
import type { Env } from "../apps/api/src/env.ts";
import { liveTicket, readLiveTicket } from "../apps/api/src/live/ticket.ts";
import { nodePlatform, type NodePlatform } from "../apps/api/src/node/platform.ts";
import { hubObjectName } from "../apps/api/src/tenancy.ts";

// Workers add timingSafeEqual to crypto.subtle; Node has it on the crypto module only.
(crypto.subtle as unknown as { timingSafeEqual?: unknown }).timingSafeEqual ??= (a: ArrayBuffer, b: ArrayBuffer) => timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Browsers connect to the live hub of their own tenant, the one emit() and the delta buffer send to (ADR 0049):
 * the ticket names the tenant, and only that tenant's hub knows its secret.
 */
const SECRET = "4f0c6a8e-2b1d-4c3e-9a7f-0123456789ab";
const TOKEN = "service-token";

describe("live tickets", () => {
  it("name the tenant's hub and carry the hub's secret", () => {
    expect(readLiveTicket(liveTicket("owner", SECRET))).toEqual({ hub: "main", secret: SECRET });
    expect(readLiveTicket(liveTicket("acme", SECRET))).toEqual({ hub: hubObjectName("acme"), secret: SECRET });
  });

  it("refuse anything that is no ticket of ours", () => {
    for (const ticket of [null, "", SECRET, "owner~", "~" + SECRET, "own er~" + SECRET, "owner~not-a-secret", "a/b~" + SECRET, "x".repeat(65) + "~" + SECRET]) {
      expect(readLiveTicket(ticket)).toBeNull();
    }
  });
});

/** Hubs that remember which secrets they issued, like the Durable Object and the Node hub. */
function hubs() {
  const issued = new Map<string, Set<string>>();
  const asked: string[] = [];
  const env = {
    API_SERVICE_TOKEN: TOKEN,
    API_ENV: "test",
    HUB: {
      get: (name: string) => ({
        broadcast: async () => 0,
        issueTicket: async () => {
          const secret = crypto.randomUUID();
          issued.set(name, (issued.get(name) ?? new Set()).add(secret));
          return secret;
        },
        fetch: async (request: Request) => {
          asked.push(name);
          const secret = new URL(request.url).searchParams.get("ticket") ?? "";
          return issued.get(name)?.delete(secret) ? new Response("connected") : new Response("Ticket ungültig oder abgelaufen", { status: 401 });
        },
      }),
    },
  } as unknown as Env;
  const call = (path: string, method = "GET") =>
    api.fetch(new Request(`https://api.test${path}`, { method, headers: { authorization: `Bearer ${TOKEN}`, "x-portal-actor": "test", upgrade: "websocket" } }), env, {} as ExecutionContext);
  return { call, asked };
}

describe("live routes on the Worker", () => {
  it("issue a ticket at the caller's hub and connect there once", async () => {
    const { call, asked } = hubs();
    const { ticket } = (await (await call("/api/live-ticket", "POST")).json()) as { ticket: string };
    expect(ticket.startsWith("owner~")).toBe(true);

    const first = await call(`/api/live?ticket=${encodeURIComponent(ticket)}`);
    expect(first.status).toBe(200);
    expect(asked).toEqual(["main"]);
    expect((await call(`/api/live?ticket=${encodeURIComponent(ticket)}`)).status).toBe(401);
  });

  it("refuse a ticket that names another tenant, and garbage before any hub is asked", async () => {
    const { call, asked } = hubs();
    const { ticket } = (await (await call("/api/live-ticket", "POST")).json()) as { ticket: string };
    const forged = "acme~" + ticket.slice("owner~".length);
    expect((await call(`/api/live?ticket=${encodeURIComponent(forged)}`)).status).toBe(401);
    expect(asked).toEqual([hubObjectName("acme")]);

    expect((await call("/api/live?ticket=nonsense")).status).toBe(401);
    expect((await call("/api/live")).status).toBe(401);
    expect(asked).toHaveLength(1);
  });
});

describe("live hubs on the Node host", () => {
  let platform: NodePlatform | undefined;
  afterEach(() => {
    platform?.close();
    platform = undefined;
  });

  it("keep one hub per tenant, so a tenant's events reach only its own browsers", async () => {
    platform = nodePlatform({ dataDir: null, vars: { API_SERVICE_TOKEN: TOKEN } });
    const owner = platform.env.HUB.get(hubObjectName("owner"));
    const acme = platform.env.HUB.get(hubObjectName("acme"));
    expect(owner).toBe(platform.hub);
    expect(acme).not.toBe(owner);
    expect(platform.env.HUB.get(hubObjectName("acme"))).toBe(acme);

    const secret = await owner.issueTicket();
    expect(platform.liveHub(hubObjectName("acme")).redeem(secret)).toBe(false);
    expect(platform.liveHub("main").redeem(secret)).toBe(true);

    const seen: string[] = [];
    await platform.hub.connect({ send: (text) => void seen.push(text), close: () => undefined });
    seen.length = 0;
    expect(await acme.broadcast("for acme")).toBe(0);
    expect(await owner.broadcast("for the owner")).toBe(1);
    expect(seen).toEqual(["for the owner"]);
  });
});
