import type { Env } from "../env.ts";
import { keyStoreConfigured } from "../models/credentials.ts";
import { type BackupEnvelope, type BackupMeta, type BackupPayload, type BackupVariable, BackupFormatError, importRecipient, sealBackup, sha256 } from "./backup-format.ts";
import { open, VaultError, vaultKey } from "./crypto.ts";

/**
 * Backups of the vault (ADR 0075). Once a day, and whenever the owner asks, every variable of a tenant is written
 * into one file in the blob store, sealed to the tenant's recipient key. The API holds the public half only: it
 * writes backups and cannot open one. Restoring is the owner's act, on the owner's machine (`pnpm ugur vars backup`).
 */
export const BACKUP_PREFIX = "vault-backups";
/** The newest backups that are always kept. */
export const KEEP_NEWEST = 30;
/** Beyond those, the first backup of each of the last months. */
export const KEEP_MONTHS = 12;
const DAILY_MARK = "vault:backup:day";

export interface Recipient {
  fingerprint: string;
  setBy: string | null;
  setAt: number;
}

export interface BackupEntry {
  id: string;
  createdAt: number;
  trigger: "schedule" | "owner";
  fingerprint: string;
  variables: number;
  versions: number;
  groups: number;
  bytes: number;
  digest: string;
  createdBy: string | null;
}

interface BackupRow {
  id: string;
  blob_key: string;
  fingerprint: string;
  origin: BackupEntry["trigger"];
  variable_count: number;
  version_count: number;
  group_count: number;
  bytes: number;
  digest: string;
  created_by: string | null;
  created_at: number;
}

const BACKUP_COLUMNS = "id, blob_key, fingerprint, origin, variable_count, version_count, group_count, bytes, digest, created_by, created_at";

const entryOf = (row: BackupRow): BackupEntry => ({
  id: row.id,
  createdAt: Number(row.created_at),
  trigger: row.origin,
  fingerprint: row.fingerprint,
  variables: Number(row.variable_count),
  versions: Number(row.version_count),
  groups: Number(row.group_count),
  bytes: Number(row.bytes),
  digest: row.digest,
  createdBy: row.created_by,
});

export async function recipientOf(env: Env, tenantId: string): Promise<Recipient | null> {
  const row = await env.DB.prepare("SELECT fingerprint, set_by, set_at FROM vault_backup_recipients WHERE tenant_id = ?").bind(tenantId).first<{ fingerprint: string; set_by: string | null; set_at: number }>();
  return row ? { fingerprint: row.fingerprint, setBy: row.set_by, setAt: Number(row.set_at) } : null;
}

/** Sets the key new backups are sealed to. Earlier backups stay sealed to the key they were written for. */
export async function setRecipient(env: Env, tenantId: string, actor: string, publicKey: unknown): Promise<Recipient> {
  if (typeof publicKey !== "string" || !publicKey.trim()) throw new VaultError("publicKey fehlt.", 400);
  let fingerprint: string;
  try {
    ({ fingerprint } = await importRecipient(publicKey));
  } catch (error) {
    throw new VaultError(error instanceof BackupFormatError ? error.message : "Der Schlüssel ließ sich nicht lesen.", 400);
  }
  await env.DB.prepare(
    `INSERT INTO vault_backup_recipients (tenant_id, public_key, fingerprint, set_by) VALUES (?, ?, ?, ?)
     ON CONFLICT (tenant_id) DO UPDATE SET public_key = excluded.public_key, fingerprint = excluded.fingerprint, set_by = excluded.set_by, set_at = unixepoch()`,
  )
    .bind(tenantId, publicKey.trim(), fingerprint, actor.slice(0, 200))
    .run();
  return (await recipientOf(env, tenantId)) as Recipient;
}

export async function listBackups(env: Env, tenantId: string): Promise<BackupEntry[]> {
  const { results } = await env.DB.prepare(`SELECT ${BACKUP_COLUMNS} FROM vault_backups WHERE tenant_id = ? ORDER BY created_at DESC, id DESC`).bind(tenantId).all<BackupRow>();
  return results.map(entryOf);
}

/** The sealed file of one backup, as it lies in the blob store; null when the tenant has none with this id. */
export async function readBackup(env: Env, tenantId: string, id: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT blob_key FROM vault_backups WHERE tenant_id = ? AND id = ?").bind(tenantId, id).first<{ blob_key: string }>();
  if (!row) return null;
  const blob = await env.FILES.get(row.blob_key);
  if (!blob) throw new VaultError("Die Datei dieser Sicherung liegt nicht mehr im Speicher.", 410);
  return blob.text();
}

/** Everything the tenant's vault holds, readable. Lives in memory for the length of one backup and nowhere else. */
async function payloadOf(env: Env, tenantId: string): Promise<{ payload: BackupPayload; versions: number }> {
  const [groups, attachments, variables, versions, projects] = await Promise.all([
    env.DB.prepare("SELECT id, name, note FROM variable_groups WHERE tenant_id = ? ORDER BY name").bind(tenantId).all<{ id: string; name: string; note: string | null }>(),
    env.DB.prepare("SELECT project_id, group_id, position FROM project_variable_groups WHERE tenant_id = ? ORDER BY project_id, position").bind(tenantId).all<{ project_id: string; group_id: string; position: number }>(),
    env.DB.prepare("SELECT id, owner_kind, owner_id, name, stage, kind, is_test, ciphertext, iv, version, note FROM variables WHERE tenant_id = ? ORDER BY owner_kind, owner_id, name, stage")
      .bind(tenantId)
      .all<{ id: string; owner_kind: "project" | "group"; owner_id: string; name: string; stage: string; kind: "secret" | "plain"; is_test: number; ciphertext: string; iv: string; version: number; note: string | null }>(),
    env.DB.prepare("SELECT variable_id, version, kind, is_test, ciphertext, iv FROM variable_versions WHERE tenant_id = ? ORDER BY variable_id, version")
      .bind(tenantId)
      .all<{ variable_id: string; version: number; kind: string; is_test: number; ciphertext: string; iv: string }>(),
    env.DB.prepare("SELECT id, key, name FROM projects WHERE tenant_id = ?").bind(tenantId).all<{ id: string; key: string | null; name: string }>(),
  ]);
  const key = await vaultKey(env, tenantId);
  const earlier = new Map<string, typeof versions.results>();
  for (const row of versions.results) earlier.set(row.variable_id, [...(earlier.get(row.variable_id) ?? []), row]);

  const out: BackupVariable[] = [];
  let kept = 0;
  for (const row of variables.results) {
    const binding = { tenantId, ownerKind: row.owner_kind, ownerId: row.owner_id, name: row.name, stage: row.stage };
    // A value that does not decrypt fails the whole backup: a file that silently lacks one would look complete.
    const value = await open(key, binding, row);
    const history: BackupVariable["history"] = [];
    for (const version of earlier.get(row.id) ?? []) {
      if (Number(version.version) === Number(row.version)) continue;
      history.push({ version: Number(version.version), kind: version.kind, test: Boolean(version.is_test), value: await open(key, binding, version) });
    }
    kept += history.length + 1;
    out.push({ ownerKind: row.owner_kind, ownerId: row.owner_id, name: row.name, stage: row.stage, kind: row.kind, test: Boolean(row.is_test), version: Number(row.version), note: row.note, value, history });
  }
  const owners = new Set(out.filter((entry) => entry.ownerKind === "project").map((entry) => entry.ownerId));
  for (const row of attachments.results) owners.add(row.project_id);
  return {
    versions: kept,
    payload: {
      projects: projects.results.filter((project) => owners.has(project.id)),
      groups: groups.results,
      attachments: attachments.results.map((row) => ({ projectId: row.project_id, groupId: row.group_id, position: Number(row.position) })),
      variables: out,
    },
  };
}

/**
 * Which backups may go: everything but the newest ones and the first of each recent month. Pure, so the rule is
 * tested by itself. `backups` newest first.
 */
export function expired<T extends { id: string; createdAt: number }>(backups: readonly T[], now: number): T[] {
  const sorted = [...backups].sort((a, b) => b.createdAt - a.createdAt);
  const keep = new Set(sorted.slice(0, KEEP_NEWEST).map((backup) => backup.id));
  const monthOf = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 7);
  const oldest = new Date(now * 1000);
  oldest.setUTCMonth(oldest.getUTCMonth() - KEEP_MONTHS);
  const firstOfMonth = new Map<string, T>();
  for (const backup of sorted) firstOfMonth.set(monthOf(backup.createdAt), backup);
  for (const [month, backup] of firstOfMonth) if (month >= oldest.toISOString().slice(0, 7)) keep.add(backup.id);
  return sorted.filter((backup) => !keep.has(backup.id));
}

async function prune(env: Env, tenantId: string): Promise<number> {
  const { results } = await env.DB.prepare("SELECT id, blob_key, created_at FROM vault_backups WHERE tenant_id = ?").bind(tenantId).all<{ id: string; blob_key: string; created_at: number }>();
  const gone = expired(results.map((row) => ({ id: row.id, createdAt: Number(row.created_at), blobKey: row.blob_key })), Math.floor(Date.now() / 1000));
  for (const backup of gone) {
    await env.FILES.delete(backup.blobKey);
    await env.DB.prepare("DELETE FROM vault_backups WHERE tenant_id = ? AND id = ?").bind(tenantId, backup.id).run();
  }
  return gone.length;
}

/** Writes one backup of the tenant's vault into the blob store and returns its entry. */
export async function createBackup(env: Env, tenantId: string, actor: string, trigger: BackupEntry["trigger"]): Promise<BackupEntry> {
  const stored = await env.DB.prepare("SELECT public_key FROM vault_backup_recipients WHERE tenant_id = ?").bind(tenantId).first<{ public_key: string }>();
  if (!stored) throw new VaultError("Für Sicherungen ist noch kein Schlüssel hinterlegt (pnpm ugur vars backup init).", 409);
  const recipient = await importRecipient(stored.public_key);
  const { payload, versions } = await payloadOf(env, tenantId);
  const id = crypto.randomUUID();
  const createdAt = new Date();
  const meta: BackupMeta = {
    tenantId,
    apiEnv: env.API_ENV || "unknown",
    createdAt: createdAt.toISOString(),
    trigger,
    variables: payload.variables.length,
    versions,
    groups: payload.groups.length,
    projects: payload.projects.length,
  };
  const envelope: BackupEnvelope = await sealBackup(recipient, meta, payload);
  const text = JSON.stringify(envelope);
  // The name alone finds a backup again when the database with this table is the thing that was lost.
  const blobKey = `${BACKUP_PREFIX}/${meta.apiEnv}/${tenantId}/${meta.createdAt.replaceAll(":", "-")}-${id.slice(0, 8)}.json`;
  const digest = await sha256(text);
  await env.FILES.put(blobKey, text);
  await env.DB.prepare("INSERT INTO vault_backups (id, tenant_id, blob_key, fingerprint, origin, variable_count, version_count, group_count, bytes, digest, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, tenantId, blobKey, recipient.fingerprint, trigger, meta.variables, versions, meta.groups, new TextEncoder().encode(text).length, digest, actor.slice(0, 200), Math.floor(createdAt.getTime() / 1000))
    .run();
  await prune(env, tenantId);
  const row = await env.DB.prepare(`SELECT ${BACKUP_COLUMNS} FROM vault_backups WHERE tenant_id = ? AND id = ?`).bind(tenantId, id).first<BackupRow>();
  return entryOf(row as BackupRow);
}

/**
 * The clock's part: once a day, one backup for every tenant that has set a recipient. Returns how many were written.
 * A tenant whose backup fails does not cost the others theirs; the failure is thrown at the end, by tenant only.
 */
export async function backupDaily(env: Env, now = new Date()): Promise<number> {
  if (!keyStoreConfigured(env)) return 0;
  const day = now.toISOString().slice(0, 10);
  if ((await env.CONFIG.get(DAILY_MARK)) === day) return 0;
  const { results } = await env.DB.prepare("SELECT tenant_id FROM vault_backup_recipients ORDER BY tenant_id").all<{ tenant_id: string }>();
  const failed: string[] = [];
  let written = 0;
  for (const { tenant_id: tenantId } of results) {
    try {
      await createBackup(env, tenantId, "schedule", "schedule");
      written += 1;
    } catch {
      failed.push(tenantId);
    }
  }
  // Marked only when every tenant has its backup: a failed day is tried again at the next tick.
  if (!failed.length) await env.CONFIG.put(DAILY_MARK, day);
  if (failed.length) throw new Error(`Tresor-Sicherung fehlgeschlagen für ${failed.length} Mandant(en): ${failed.join(", ")}`);
  return written;
}
