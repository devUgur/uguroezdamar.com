/**
 * The file format of a vault backup (ADR 0075). Pure Web Crypto, no binding and no database: the API seals with it,
 * and the CLI opens the same file on the owner's machine, with the API switched off.
 *
 * A backup is sealed to a recipient: an RSA key pair whose public half the API holds and whose private half never
 * leaves the owner. The API can therefore write backups and cannot read one. The private half lives in a key file,
 * itself encrypted under a passphrase (PBKDF2, AES-GCM), so the file alone opens nothing.
 */
export const BACKUP_FORMAT = "ugur-vault-backup";
export const KEY_FORMAT = "ugur-vault-backup-key";
export const FORMAT_VERSION = 1;
/** OWASP's figure for PBKDF2-HMAC-SHA256 (2023). */
export const KDF_ITERATIONS = 600_000;
export const MIN_MODULUS_BITS = 2048;
export const MIN_PASSPHRASE_LENGTH = 12;

export class BackupFormatError extends Error {}

/** One value as the backup holds it: readable, with what it is bound to. */
export interface BackupVariable {
  ownerKind: "project" | "group";
  ownerId: string;
  name: string;
  stage: string;
  kind: "secret" | "plain";
  test: boolean;
  version: number;
  note: string | null;
  value: string;
  /** Earlier versions that are still kept, oldest first, without the current one. */
  history: { version: number; kind: string; test: boolean; value: string }[];
}

export interface BackupPayload {
  projects: { id: string; key: string | null; name: string }[];
  groups: { id: string; name: string; note: string | null }[];
  /** Which groups a project includes, in the order they are resolved. */
  attachments: { projectId: string; groupId: string; position: number }[];
  variables: BackupVariable[];
}

/** What a backup says about itself without being opened. Bound to the ciphertext: changing it breaks the file. */
export interface BackupMeta {
  tenantId: string;
  /** Which API wrote it: production, dev. */
  apiEnv: string;
  createdAt: string;
  trigger: "schedule" | "owner";
  variables: number;
  versions: number;
  groups: number;
  projects: number;
}

export interface BackupEnvelope {
  format: typeof BACKUP_FORMAT;
  version: number;
  /** SHA-256 of the recipient's public key: says which key file opens this backup. */
  fingerprint: string;
  meta: BackupMeta;
  /** The backup's own AES key, wrapped for the recipient (RSA-OAEP, SHA-256). */
  wrappedKey: string;
  iv: string;
  ciphertext: string;
}

export interface KeyFile {
  format: typeof KEY_FORMAT;
  version: number;
  fingerprint: string;
  /** SPKI, base64. This is what the API gets. */
  publicKey: string;
  kdf: { name: "PBKDF2"; hash: "SHA-256"; iterations: number; salt: string };
  iv: string;
  /** PKCS#8, encrypted under the passphrase. */
  privateKey: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const RSA = { name: "RSA-OAEP", hash: "SHA-256" } as const;
/** A Web Crypto key, named so that the Worker's and Node's typings both know it. */
export type Key = Awaited<ReturnType<typeof crypto.subtle.importKey>>;

function base64(bytes: Uint8Array): string {
  let text = "";
  for (let index = 0; index < bytes.length; index += 8192) text += String.fromCharCode(...bytes.subarray(index, index + 8192));
  return btoa(text);
}

function unbase64(text: string): Uint8Array {
  try {
    return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
  } catch {
    throw new BackupFormatError("Die Datei ist beschädigt (kein gültiges Base64).");
  }
}

const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export async function sha256(bytes: Uint8Array | string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", typeof bytes === "string" ? encoder.encode(bytes) : bytes));
}

/** The public key as the API uses it; throws when it is not an RSA key of at least 2048 bits. */
export async function importRecipient(publicKey: string): Promise<{ key: Key; fingerprint: string }> {
  const spki = unbase64(publicKey.trim());
  let key: Key;
  try {
    key = await crypto.subtle.importKey("spki", spki, RSA, false, ["encrypt"]);
  } catch {
    throw new BackupFormatError("Kein gültiger öffentlicher Schlüssel (erwartet: RSA, SPKI, Base64).");
  }
  const bits = (key.algorithm as unknown as { modulusLength: number }).modulusLength;
  if (bits < MIN_MODULUS_BITS) throw new BackupFormatError(`Der Schlüssel hat ${bits} Bit, mindestens ${MIN_MODULUS_BITS}.`);
  return { key, fingerprint: await sha256(spki) };
}

async function passphraseKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<Key> {
  const base = await crypto.subtle.importKey("raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** A new recipient. The key file is what the owner keeps; its `publicKey` is what the API gets. */
export async function createKeyFile(passphrase: string, options: { modulusLength?: number; iterations?: number } = {}): Promise<KeyFile> {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) throw new BackupFormatError(`Das Kennwort braucht mindestens ${MIN_PASSPHRASE_LENGTH} Zeichen.`);
  const iterations = options.iterations ?? KDF_ITERATIONS;
  const pair = (await crypto.subtle.generateKey({ ...RSA, modulusLength: options.modulusLength ?? 4096, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["encrypt", "decrypt"])) as { publicKey: Key; privateKey: Key };
  const spki = new Uint8Array((await crypto.subtle.exportKey("spki", pair.publicKey)) as ArrayBuffer);
  const pkcs8 = (await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer;
  const fingerprint = await sha256(spki);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(fingerprint) }, await passphraseKey(passphrase, salt, iterations), pkcs8);
  return {
    format: KEY_FORMAT,
    version: FORMAT_VERSION,
    fingerprint,
    publicKey: base64(spki),
    kdf: { name: "PBKDF2", hash: "SHA-256", iterations, salt: base64(salt) },
    iv: base64(iv),
    privateKey: base64(new Uint8Array(sealed)),
  };
}

export function parseKeyFile(text: string): KeyFile {
  let value: Partial<KeyFile>;
  try {
    value = JSON.parse(text) as Partial<KeyFile>;
  } catch {
    throw new BackupFormatError("Die Schlüsseldatei ist kein JSON.");
  }
  if (value?.format !== KEY_FORMAT || value.version !== FORMAT_VERSION) throw new BackupFormatError("Das ist keine Schlüsseldatei einer Tresor-Sicherung (Fassung 1).");
  if (typeof value.publicKey !== "string" || typeof value.privateKey !== "string" || typeof value.iv !== "string" || typeof value.fingerprint !== "string" || typeof value.kdf?.salt !== "string" || !Number.isInteger(value.kdf?.iterations)) {
    throw new BackupFormatError("Die Schlüsseldatei ist unvollständig.");
  }
  return value as KeyFile;
}

export function parseEnvelope(text: string): BackupEnvelope {
  let value: Partial<BackupEnvelope>;
  try {
    value = JSON.parse(text) as Partial<BackupEnvelope>;
  } catch {
    throw new BackupFormatError("Die Sicherung ist kein JSON.");
  }
  if (value?.format !== BACKUP_FORMAT || value.version !== FORMAT_VERSION) throw new BackupFormatError("Das ist keine Tresor-Sicherung (Fassung 1).");
  if (typeof value.wrappedKey !== "string" || typeof value.iv !== "string" || typeof value.ciphertext !== "string" || typeof value.fingerprint !== "string" || !value.meta || typeof value.meta !== "object") {
    throw new BackupFormatError("Die Sicherung ist unvollständig.");
  }
  return value as BackupEnvelope;
}

const bound = (fingerprint: string, meta: BackupMeta): Uint8Array => encoder.encode(`${BACKUP_FORMAT}\n${FORMAT_VERSION}\n${fingerprint}\n${JSON.stringify(meta)}`);

/** Seals a payload for the recipient. Each backup gets a key of its own; only the recipient's private key unwraps it. */
export async function sealBackup(recipient: { key: Key; fingerprint: string }, meta: BackupMeta, payload: BackupPayload): Promise<BackupEnvelope> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bound(recipient.fingerprint, meta) }, key, encoder.encode(JSON.stringify(payload)));
  const wrappedKey = await crypto.subtle.encrypt(RSA, recipient.key, raw);
  raw.fill(0);
  return { format: BACKUP_FORMAT, version: FORMAT_VERSION, fingerprint: recipient.fingerprint, meta, wrappedKey: base64(new Uint8Array(wrappedKey)), iv: base64(iv), ciphertext: base64(new Uint8Array(ciphertext)) };
}

/** Opens a backup with the key file and its passphrase. Nothing here talks to the API. */
export async function openBackup(keyFile: KeyFile, passphrase: string, envelope: BackupEnvelope): Promise<BackupPayload> {
  if (envelope.fingerprint !== keyFile.fingerprint) {
    throw new BackupFormatError(`Diese Sicherung gehört zu einem anderen Schlüssel (${envelope.fingerprint.slice(0, 16)}), die Schlüsseldatei ist ${keyFile.fingerprint.slice(0, 16)}.`);
  }
  let privateKey: Key;
  try {
    const unlock = await passphraseKey(passphrase, unbase64(keyFile.kdf.salt), keyFile.kdf.iterations);
    const pkcs8 = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unbase64(keyFile.iv), additionalData: encoder.encode(keyFile.fingerprint) }, unlock, unbase64(keyFile.privateKey));
    privateKey = await crypto.subtle.importKey("pkcs8", pkcs8, RSA, false, ["decrypt"]);
  } catch {
    throw new BackupFormatError("Das Kennwort passt nicht zur Schlüsseldatei.");
  }
  try {
    const raw = await crypto.subtle.decrypt(RSA, privateKey, unbase64(envelope.wrappedKey));
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unbase64(envelope.iv), additionalData: bound(envelope.fingerprint, envelope.meta) }, key, unbase64(envelope.ciphertext));
    return JSON.parse(decoder.decode(plain)) as BackupPayload;
  } catch {
    throw new BackupFormatError("Die Sicherung lässt sich nicht öffnen: Sie wurde verändert oder ist beschädigt.");
  }
}
