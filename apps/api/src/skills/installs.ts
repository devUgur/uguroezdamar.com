import type { SqlPort } from "../platform/ports.ts";
import type { Finding } from "./checks.ts";
import type { ImportedSkill, RemovedFile } from "./import.ts";

/**
 * Installed skills in D1 (ADR 0068, migration 0076): source, frozen version, install per agent and project, and the
 * overrides per step. The bundle itself lies in R2 (bundle.ts); these rows point to it by its hash.
 */

export interface InstallScope {
  agentId: string | null;
  projectId: string | null;
}

export interface VersionRecord {
  name: string;
  description: string;
  contentHash: string;
  files: number;
  bytes: number;
  findings: Finding[];
  removed: RemovedFile[];
}

export interface InstalledSkill {
  id: string;
  agentId: string | null;
  projectId: string | null;
  enabled: boolean;
  /** Steps where the install is switched against its own setting. */
  steps: Record<string, boolean>;
  name: string;
  description: string;
  source: { owner: string; repo: string; path: string; ref: string; url: string; license: string | null };
  version: { commit: string; treeSha: string; contentHash: string; files: number; bytes: number; findings: Finding[]; removed: RemovedFile[]; createdAt: number };
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
}

const PLACE = "tenant_id = ? AND host = 'github' AND lower(owner) = lower(?) AND lower(repo) = lower(?) AND path = ?";

/** The install of a source for exactly this scope, if there is one. */
export async function findInstall(db: SqlPort, tenantId: string, skill: Pick<ImportedSkill, "owner" | "repo" | "path">, scope: InstallScope): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT i.id FROM skill_installs i JOIN skill_sources s ON s.id = i.source_id
        WHERE i.tenant_id = ? AND s.tenant_id = ? AND s.host = 'github' AND lower(s.owner) = lower(?) AND lower(s.repo) = lower(?) AND s.path = ?
          AND COALESCE(i.agent_id, '') = ? AND COALESCE(i.project_id, '') = ?`,
    )
    .bind(tenantId, tenantId, skill.owner, skill.repo, skill.path, scope.agentId ?? "", scope.projectId ?? "")
    .first<{ id: string }>();
  return row?.id ?? null;
}

/** Source, version and install in one transaction; source and version are reused when they exist. Returns the install's id. */
export async function saveInstall(db: SqlPort, tenantId: string, skill: ImportedSkill, url: string, version: VersionRecord, scope: InstallScope, actor: string): Promise<string> {
  const installId = crypto.randomUUID();
  await db.batch([
    db
      .prepare("INSERT INTO skill_sources (id, tenant_id, host, owner, repo, path, ref, url, license, created_by) VALUES (?, ?, 'github', ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
      .bind(crypto.randomUUID(), tenantId, skill.owner, skill.repo, skill.path, skill.ref, url, skill.license, actor),
    db
      .prepare(
        `INSERT INTO skill_versions (id, tenant_id, source_id, commit_sha, tree_sha, content_hash, name, description, files, bytes, findings, removed, created_by)
         SELECT ?, ?, id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM skill_sources WHERE ${PLACE} ON CONFLICT DO NOTHING`,
      )
      .bind(crypto.randomUUID(), tenantId, skill.commit, skill.treeSha, version.contentHash, version.name, version.description, version.files, version.bytes, JSON.stringify(version.findings), JSON.stringify(version.removed), actor, tenantId, skill.owner, skill.repo, skill.path),
    db
      .prepare(
        `INSERT INTO skill_installs (id, tenant_id, source_id, version_id, agent_id, project_id, created_by, updated_by)
         SELECT ?, ?, v.source_id, v.id, ?, ?, ?, ? FROM skill_versions v
          WHERE v.tenant_id = ? AND v.tree_sha = ? AND v.source_id = (SELECT id FROM skill_sources WHERE ${PLACE})`,
      )
      .bind(installId, tenantId, scope.agentId, scope.projectId, actor, actor, tenantId, skill.treeSha, tenantId, skill.owner, skill.repo, skill.path),
  ]);
  return installId;
}

interface InstallRow {
  id: string;
  agent_id: string | null;
  project_id: string | null;
  enabled: number;
  created_by: string | null;
  created_at: number;
  updated_at: number;
  owner: string;
  repo: string;
  path: string;
  ref: string;
  url: string;
  license: string | null;
  name: string;
  description: string;
  commit_sha: string;
  tree_sha: string;
  content_hash: string;
  files: number;
  bytes: number;
  findings: string;
  removed: string;
  version_created_at: number;
}

const parse = <T>(text: string, fallback: T): T => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
};

/**
 * Installs, newest first. With an agent or a project, those that reach it: its own and those for every agent or every
 * project. With `id`, that one install.
 */
export async function listInstalls(db: SqlPort, tenantId: string, filter: { agentId?: string | null; projectId?: string | null; id?: string } = {}): Promise<InstalledSkill[]> {
  const agent = filter.agentId ?? null;
  const project = filter.projectId ?? null;
  const id = filter.id ?? null;
  const [installs, overrides] = await Promise.all([
    db
      .prepare(
        `SELECT i.id, i.agent_id, i.project_id, i.enabled, i.created_by, i.created_at, i.updated_at,
                s.owner, s.repo, s.path, s.ref, s.url, s.license,
                v.name, v.description, v.commit_sha, v.tree_sha, v.content_hash, v.files, v.bytes, v.findings, v.removed, v.created_at AS version_created_at
           FROM skill_installs i
           JOIN skill_sources s ON s.id = i.source_id
           JOIN skill_versions v ON v.id = i.version_id
          WHERE i.tenant_id = ?
            AND (? IS NULL OR i.agent_id IS NULL OR i.agent_id = ?)
            AND (? IS NULL OR i.project_id IS NULL OR i.project_id = ?)
            AND (? IS NULL OR i.id = ?)
          ORDER BY i.created_at DESC, i.id`,
      )
      .bind(tenantId, agent, agent, project, project, id, id)
      .all<InstallRow>(),
    db.prepare("SELECT install_id, step, enabled FROM skill_install_overrides WHERE tenant_id = ? AND (? IS NULL OR install_id = ?)").bind(tenantId, id, id).all<{ install_id: string; step: string; enabled: number }>(),
  ]);
  const steps = new Map<string, Record<string, boolean>>();
  for (const row of overrides.results) steps.set(row.install_id, { ...steps.get(row.install_id), [row.step]: Boolean(row.enabled) });
  return installs.results.map((row) => ({
    id: row.id,
    agentId: row.agent_id,
    projectId: row.project_id,
    enabled: Boolean(row.enabled),
    steps: steps.get(row.id) ?? {},
    name: row.name,
    description: row.description,
    source: { owner: row.owner, repo: row.repo, path: row.path, ref: row.ref, url: row.url, license: row.license },
    version: {
      commit: row.commit_sha,
      treeSha: row.tree_sha,
      contentHash: row.content_hash,
      files: Number(row.files),
      bytes: Number(row.bytes),
      findings: parse<Finding[]>(row.findings, []),
      removed: parse<RemovedFile[]>(row.removed, []),
      createdAt: Number(row.version_created_at),
    },
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }));
}

/** Switches an install and its steps in one transaction; a step set to null follows the install again. False when it does not exist. */
export async function updateInstall(db: SqlPort, tenantId: string, id: string, change: { enabled?: boolean; steps?: Record<string, boolean | null> }, actor: string): Promise<boolean> {
  const exists = await db.prepare("SELECT 1 FROM skill_installs WHERE tenant_id = ? AND id = ?").bind(tenantId, id).first();
  if (!exists) return false;
  const statements = [
    db
      .prepare("UPDATE skill_installs SET enabled = COALESCE(?, enabled), updated_by = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?")
      .bind(change.enabled === undefined ? null : change.enabled ? 1 : 0, actor, tenantId, id),
  ];
  for (const [step, enabled] of Object.entries(change.steps ?? {})) {
    statements.push(
      enabled === null
        ? db.prepare("DELETE FROM skill_install_overrides WHERE tenant_id = ? AND install_id = ? AND step = ?").bind(tenantId, id, step)
        : db
            .prepare(
              `INSERT INTO skill_install_overrides (tenant_id, install_id, step, enabled, updated_by) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT (install_id, step) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = unixepoch()`,
            )
            .bind(tenantId, id, step, enabled ? 1 : 0, actor),
    );
  }
  await db.batch(statements);
  return true;
}

/** Removes an install with its overrides. Source, version and bundle stay: they are the record of what was installed. */
export async function deleteInstall(db: SqlPort, tenantId: string, id: string): Promise<boolean> {
  const [, removed] = await db.batch([
    db.prepare("DELETE FROM skill_install_overrides WHERE tenant_id = ? AND install_id = ?").bind(tenantId, id),
    db.prepare("DELETE FROM skill_installs WHERE tenant_id = ? AND id = ?").bind(tenantId, id),
  ]);
  return (removed?.meta.changes ?? 0) > 0;
}
