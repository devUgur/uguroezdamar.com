import type { Env } from "../env.ts";
import type { SqlStatement } from "../platform/ports.ts";
import { encodePath, type RepoReader, TraceGithubError } from "../trace/github.ts";
import { type EnvProject, placeAll, syncDeployments } from "./deployments.ts";
import { MANIFEST_PATH, parseManifest } from "./manifest.ts";

/**
 * Keeps a project's wanted apps in step with `.github/platform.json` on its integration branch (ADR 0063, E1): read
 * on a push that touches the file, and in the cron whenever the branch moved since the last reading. A broken file is
 * shown at the project and changes nothing else; the apps of the last good reading stay.
 */
export async function envProject(env: Env, tenantId: string, projectId: string): Promise<EnvProject | null> {
  const row = await env.DB.prepare("SELECT repo, default_branch, write_mode FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'")
    .bind(tenantId, projectId).first<{ repo: string | null; default_branch: string | null; write_mode: string | null }>();
  if (!row?.repo) return null;
  return { tenantId, projectId, repo: row.repo, integration: row.write_mode === "dev-first" ? "dev" : row.default_branch || "main" };
}

/** Base64 of GitHub's contents API to text; GitHub breaks it into lines. */
function decode(content: string): string {
  const binary = atob(content.replace(/\s+/g, ""));
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

export type ManifestState = "present" | "absent" | "invalid";

/** Reads the manifest at `head` (default: the integration branch) and applies it. */
export async function readManifest(env: Env, project: EnvProject, reader: RepoReader, head: string | null): Promise<{ state: ManifestState; error: string | null }> {
  const at = head ?? project.integration;
  const file = await reader.get<{ type?: string; encoding?: string; content?: string }>(`/repos/${encodePath(project.repo)}/contents/${MANIFEST_PATH}?ref=${encodeURIComponent(at)}`);
  let state: ManifestState = "absent";
  let error: string | null = null;
  // The profile of the last good reading stays where the file is broken, as its apps do.
  let profile: { key: string | null; environment: string | null } | "keep" = { key: null, environment: null };
  const statements: SqlStatement[] = [];
  if (file) {
    const parsed = file.type === "file" && file.encoding === "base64" && typeof file.content === "string" ? parseManifest(decode(file.content)) : { error: "Keine Datei." };
    if ("error" in parsed) {
      state = "invalid";
      error = parsed.error;
      profile = "keep";
    } else {
      state = "present";
      profile = { key: parsed.project, environment: parsed.environment ? JSON.stringify(parsed.environment) : null };
      statements.push(env.DB.prepare("DELETE FROM project_apps WHERE tenant_id = ? AND project_id = ?").bind(project.tenantId, project.projectId));
      parsed.apps.forEach((app, position) =>
        statements.push(
          env.DB.prepare(
            `INSERT INTO project_apps (tenant_id, project_id, app, path, kind, target, production_url, dev_url, account, vercel_project, preview, health, source, position, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manifest', ?, unixepoch())`,
          ).bind(project.tenantId, project.projectId, app.id, app.path, app.kind, app.target, app.productionUrl, app.devUrl, app.account, app.vercelProject, app.preview ? 1 : 0, app.health, position),
        ),
      );
    }
  } else {
    statements.push(env.DB.prepare("DELETE FROM project_apps WHERE tenant_id = ? AND project_id = ? AND source = 'manifest'").bind(project.tenantId, project.projectId));
  }
  const headSha = head && /^[0-9a-f]{40}$/i.test(head) ? head.toLowerCase() : null;
  const keep = profile === "keep";
  statements.push(
    env.DB.prepare(
      `INSERT INTO project_manifests (tenant_id, project_id, state, ref, head_sha, error, project_key, environment, read_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, unixepoch())
       ON CONFLICT (tenant_id, project_id) DO UPDATE SET state = excluded.state, ref = excluded.ref, head_sha = excluded.head_sha, error = excluded.error,
         project_key = CASE WHEN ? = 1 THEN project_manifests.project_key ELSE excluded.project_key END,
         environment = CASE WHEN ? = 1 THEN project_manifests.environment ELSE excluded.environment END,
         read_at = unixepoch()`,
    ).bind(project.tenantId, project.projectId, state, project.integration, headSha, error?.slice(0, 1_000) ?? null, profile === "keep" ? null : profile.key, profile === "keep" ? null : profile.environment, keep ? 1 : 0, keep ? 1 : 0),
  );
  await env.DB.batch(statements);
  // A broken file keeps the last good apps, so nothing moves.
  if (state !== "invalid") await placeAll(env, project);
  return { state, error };
}

/**
 * After a push to the integration branch: the manifest is read when a commit touched it or it was never read;
 * otherwise only the head is noted, so the cron does not read it again for nothing.
 */
export async function manifestAfterPush(env: Env, project: EnvProject, head: string, touched: boolean, reader: () => Promise<RepoReader>): Promise<void> {
  const row = await env.DB.prepare("SELECT head_sha FROM project_manifests WHERE tenant_id = ? AND project_id = ?").bind(project.tenantId, project.projectId).first<{ head_sha: string | null }>();
  if (row && !touched) {
    await env.DB.prepare("UPDATE project_manifests SET head_sha = ? WHERE tenant_id = ? AND project_id = ?").bind(head.toLowerCase(), project.tenantId, project.projectId).run();
    return;
  }
  try {
    await readManifest(env, project, await reader(), head);
  } catch (error) {
    // The cron reads it again: the head it noted differs from the branch's.
    if (!(error instanceof TraceGithubError)) throw error;
    console.warn("[environments] manifest not read", project.projectId, error.message);
  }
}

/** The cron's share for one project, within the reader's budget: the manifest when the branch moved, then deployments. */
export async function syncEnvironments(env: Env, project: EnvProject, reader: RepoReader): Promise<{ manifest: ManifestState | null; deployments: number; error: string | null }> {
  const report = { manifest: null as ManifestState | null, deployments: 0, error: null as string | null };
  try {
    const [head, read] = await Promise.all([
      env.DB.prepare("SELECT sha FROM git_refs WHERE tenant_id = ? AND project_id = ? AND kind = 'branch' AND name = ?").bind(project.tenantId, project.projectId, project.integration).first<{ sha: string }>(),
      env.DB.prepare("SELECT head_sha FROM project_manifests WHERE tenant_id = ? AND project_id = ?").bind(project.tenantId, project.projectId).first<{ head_sha: string | null }>(),
    ]);
    if ((!read || (head && read.head_sha !== head.sha)) && reader.left() >= 2) report.manifest = (await readManifest(env, project, reader, head?.sha ?? null)).state;
    report.deployments = await syncDeployments(env, project, reader);
  } catch (error) {
    if (!(error instanceof TraceGithubError)) throw error;
    report.error = error.message;
  }
  return report;
}
