import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { keyStoreConfigured, previousKeyConfigured } from "../models/credentials.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { PARTS, PLATFORM_PARTS, resealPart, type Part, type PlatformPart, type RotationStep, type VAULT_PARTS } from "./rotate.ts";

/**
 * Rotation of the key store's secret over HTTP (ADR 0076). The platform owner's alone: it walks every tenant's sealed
 * values. Answers hold counts only.
 */
export const KEYSTORE_SCOPES = ["providers:write", "variables:write"] as const;

type VaultPart = (typeof VAULT_PARTS)[number];
/** The vault walks its own tables; handed in by the HTTP entry, the one place that may reach the vault. */
export type VaultWalker = (env: Env, part: VaultPart, options: { apply: boolean; cursor?: string | null }) => Promise<RotationStep>;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export async function handleKeyStore(request: Request, env: Env, caller: Caller, path: string, vault: VaultWalker): Promise<Response | null> {
  if (path !== "/api/keystore" && path !== "/api/keystore/rotate") return null;
  if (caller.tenantId !== OWNER_TENANT || !KEYSTORE_SCOPES.every((scope) => caller.scopes.includes(scope))) return json({ error: "Den Schlüssel der Plattform wechselt nur der Owner." }, 403);
  if (path === "/api/keystore") {
    if (request.method !== "GET") return null;
    return json({ configured: keyStoreConfigured(env), rotating: previousKeyConfigured(env), parts: PARTS });
  }
  if (request.method !== "POST") return null;
  if (!keyStoreConfigured(env)) return json({ error: "Die Schlüsselablage ist nicht eingerichtet (PROVIDER_KEYS_SECRET fehlt)." }, 503);
  let input: { part?: unknown; cursor?: unknown; apply?: unknown } = {};
  try {
    input = (await request.json()) as typeof input;
  } catch {
    // An empty body is answered below.
  }
  const part = PARTS.find((name) => name === input.part) as Part | undefined;
  if (!part) return json({ error: `part: ${PARTS.join(" | ")}` }, 400);
  const apply = input.apply === true;
  // Without the previous secret nothing can be moved; counting what is readable still works.
  if (apply && !previousKeyConfigured(env)) return json({ error: "Kein Wechsel im Gang: PROVIDER_KEYS_SECRET_PREVIOUS ist nicht gesetzt." }, 409);
  const step = (PLATFORM_PARTS as readonly string[]).includes(part)
    ? await resealPart(env, part as PlatformPart, apply)
    : await vault(env, part as VaultPart, { apply, cursor: typeof input.cursor === "string" ? input.cursor : null });
  return json(step);
}
