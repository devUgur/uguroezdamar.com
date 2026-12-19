import type { Env } from "../env.ts";
import { keyStoreConfigured, previousKeyConfigured } from "../models/credentials.ts";

/**
 * Encryption of the vault (ADR 0065, point 4): AES-GCM-256 under a key per tenant, derived (HKDF) from the Worker
 * secret PROVIDER_KEYS_SECRET with a salt of its own, so it is not the key of the model providers. Tenant, owner, name
 * and stage are bound as additional data: a row copied to another name, stage, project or tenant does not decrypt.
 */
export const KEY_VERSION = 1;

export class VaultError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface Sealed {
  ciphertext: string;
  iv: string;
}

/** What a value is bound to. */
export interface Binding {
  tenantId: string;
  ownerKind: string;
  ownerId: string;
  name: string;
  stage: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * The tenant's keys: the one everything is sealed with and, during a rotation (ADR 0076), the one before it, for
 * reading only. Derived once per request and handed to seal() and open().
 */
export interface VaultKey {
  current: CryptoKey;
  previous: CryptoKey | null;
}

async function derive(secret: string, tenantId: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("uguroezdamar/variables/v1"), info: encoder.encode(`tenant:${tenantId}`) },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function vaultKey(env: Env, tenantId: string): Promise<VaultKey> {
  if (!keyStoreConfigured(env)) throw new VaultError("Der Tresor ist nicht eingerichtet (PROVIDER_KEYS_SECRET fehlt).", 503);
  return {
    current: await derive(env.PROVIDER_KEYS_SECRET as string, tenantId),
    previous: previousKeyConfigured(env) ? await derive(env.PROVIDER_KEYS_SECRET_PREVIOUS as string, tenantId) : null,
  };
}

/** Values reach 32 KB: converted in pieces, since one call with that many arguments can exceed the stack. */
function base64(bytes: Uint8Array): string {
  let text = "";
  for (let index = 0; index < bytes.length; index += 8192) text += String.fromCharCode(...bytes.subarray(index, index + 8192));
  return btoa(text);
}

const unbase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

const bound = (binding: Binding): Uint8Array => encoder.encode([binding.tenantId, binding.ownerKind, binding.ownerId, binding.name, binding.stage].join("\n"));

/** Always under the current key. */
export async function seal(key: VaultKey, binding: Binding, plaintext: string): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bound(binding) }, key.current, encoder.encode(plaintext));
  return { ciphertext: base64(new Uint8Array(sealed)), iv: base64(iv) };
}

async function openWith(key: CryptoKey, binding: Binding, sealed: Sealed): Promise<string> {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unbase64(sealed.iv), additionalData: bound(binding) }, key, unbase64(sealed.ciphertext));
  return decoder.decode(plain);
}

/**
 * Throws when the row was moved, changed, or sealed under a secret that is neither the current one nor the one
 * before a rotation. The message never says more than that.
 */
export async function open(key: VaultKey, binding: Binding, sealed: Sealed): Promise<string> {
  try {
    return await openWith(key.current, binding, sealed);
  } catch {
    if (key.previous) {
      try {
        return await openWith(key.previous, binding, sealed);
      } catch {
        // Falls through to the one message below.
      }
    }
    throw new VaultError(`${binding.name} (${binding.stage}) lässt sich nicht entschlüsseln. Wurde PROVIDER_KEYS_SECRET gewechselt?`, 500);
  }
}

/** For a rotation: which key a value is sealed under and, for the previous one, the value sealed again under the current. */
export async function reseal(key: VaultKey, binding: Binding, sealed: Sealed): Promise<{ state: "current" | "previous" | "unreadable"; sealed?: Sealed }> {
  try {
    await openWith(key.current, binding, sealed);
    return { state: "current" };
  } catch {
    if (!key.previous) return { state: "unreadable" };
  }
  try {
    return { state: "previous", sealed: await seal(key, binding, await openWith(key.previous, binding, sealed)) };
  } catch {
    return { state: "unreadable" };
  }
}
