import { hubObjectName } from "../tenancy.ts";

/**
 * A live ticket names the tenant whose hub issued it: `<tenant>~<secret>`. Browsers cannot send headers on a
 * WebSocket, so /api/live has no login and learns from the ticket which hub to ask. Only that hub knows the secret
 * and consumes it once; naming another tenant leads to a hub that never issued it and is refused there.
 */
const SEPARATOR = "~";
const TENANT = /^[A-Za-z0-9_-]{1,64}$/;
const SECRET = /^[0-9a-f-]{36}$/i;

export function liveTicket(tenantId: string, secret: string): string {
  return `${tenantId}${SEPARATOR}${secret}`;
}

/** The hub to ask and the secret to show it, or null for anything that is no ticket of ours. */
export function readLiveTicket(ticket: string | null): { hub: string; secret: string } | null {
  if (!ticket) return null;
  const at = ticket.indexOf(SEPARATOR);
  if (at < 0) return null;
  const tenantId = ticket.slice(0, at);
  const secret = ticket.slice(at + SEPARATOR.length);
  if (!TENANT.test(tenantId) || !SECRET.test(secret)) return null;
  return { hub: hubObjectName(tenantId), secret };
}
