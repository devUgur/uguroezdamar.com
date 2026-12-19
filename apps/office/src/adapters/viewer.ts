import "server-only";

import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import type { ActionState } from "@/src/lib/action";
import { getCurrentSession } from "./session";

/** What the API lets the owner do; the office asserts exactly the scope one call needs (ADR 0050). */
export type OwnerScope = "organization:write" | "providers:write" | "github:write" | "data:read" | "variables:write";

export interface OwnerCall {
  actor: string;
  scopes: readonly OwnerScope[];
}

/** Server Actions are public endpoints: the session and the owner are checked here, in every one of them. */
export async function ownerAction(scope: OwnerScope | null, work: (who: OwnerCall) => Promise<string>): Promise<ActionState> {
  const session = await getCurrentSession();
  if (!session) return { ok: false, message: "Nicht angemeldet. Bitte die Seite neu laden." };
  if (!session.canManage) return { ok: false, message: "Das darf nur der Owner ändern." };
  try {
    return { ok: true, message: await work({ actor: session.email, scopes: scope ? [scope] : [] }) };
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false, message: reason(error) };
  }
}

export function reason(error: unknown): string {
  return error instanceof Error ? error.message : "Unbekannter Fehler";
}

/** The address the browser used for this office, so GitHub and the connect command lead back to exactly this one. */
export async function officeOrigin(): Promise<string> {
  const request = await headers();
  const host = request.get("x-forwarded-host") ?? request.get("host") ?? "localhost:3102";
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return `${request.get("x-forwarded-proto") ?? (local ? "http" : "https")}://${host}`;
}
