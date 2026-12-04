import type { Env } from "../env.ts";
import { byPath, type SkillFile } from "./import.ts";

/**
 * A cleaned skill as one file in R2, addressed by its content (ADR 0068, O7a): `skills/sha256/<hash>.json`. The same
 * files give the same bytes and the same hash on every host, so a version is stored once however often it is
 * installed, and a bundle that does not match its hash is never served.
 */

export interface SkillBundle {
  format: 1;
  files: SkillFile[];
}

export interface PackedBundle {
  json: string;
  hash: string;
  bytes: number;
}

const encoder = new TextEncoder();

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const bundleKey = (hash: string) => `skills/sha256/${hash}.json`;

/** Canonical form: files in code-point order of their paths, nothing else in the object. */
export async function packBundle(files: readonly SkillFile[]): Promise<PackedBundle> {
  const bundle: SkillBundle = { format: 1, files: [...files].sort((a, b) => byPath(a.path, b.path)).map((file) => ({ path: file.path, content: file.content })) };
  const json = JSON.stringify(bundle);
  return { json, hash: await sha256(json), bytes: encoder.encode(json).byteLength };
}

/** Stores a bundle under its hash; storing it twice changes nothing. */
export async function storeBundle(env: Env, packed: PackedBundle): Promise<string> {
  const key = bundleKey(packed.hash);
  await env.FILES.put(key, packed.json);
  return key;
}

/** A stored bundle, checked against its hash; null when it is missing or altered. */
export async function readBundle(env: Env, hash: string): Promise<SkillBundle | null> {
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  const object = await env.FILES.get(bundleKey(hash));
  if (!object) return null;
  const json = await object.text();
  if ((await sha256(json)) !== hash) {
    console.error(`skill bundle ${hash}: Inhalt passt nicht zum Hash`);
    return null;
  }
  return JSON.parse(json) as SkillBundle;
}
