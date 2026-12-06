import type { Env } from "../env.ts";
import { inChunks, placeholdersFor } from "../platform/limits.ts";
import type { SqlStatement } from "../platform/ports.ts";
import { encodePath, type RepoReader, TraceGithubError } from "../trace/github.ts";
import { type DeploymentFacts, type KnownApps, type Placement, placeDeployment } from "./placement.ts";

/**
 * GitHub's deployments in the platform's terms (ADR 0063, E1): each one stored with its latest status and the facts
 * that place it, each environment slot (app × production | dev | pr-<n>) derived from its newest deployment. Webhooks
 * (deployment, deployment_status) and the cron's reconciliation both end here, so a delivery twice and a reconciliation
 * over known deployments change nothing.
 *
 * R8 (ADR 0062): a successful deployment to dev or production links the tickets of the commits it brought, from the
 * previous successful deployment of the same slot to its own commit, as GitHub's comparison lists them.
 */
export interface EnvProject {
  tenantId: string;
  projectId: string;
  repo: string;
  /** dev for dev-first projects, else the default branch. */
  integration: string;
}

export interface GithubDeployment {
  id: number;
  sha: string;
  ref?: string | null;
  environment?: string | null;
  payload?: unknown;
  creator?: { login?: string } | null;
  created_at?: string;
  updated_at?: string;
}

export interface GithubDeploymentStatus {
  state?: string;
  environment_url?: string | null;
  log_url?: string | null;
  target_url?: string | null;
  created_at?: string;
}

export const DEPLOYMENT_STATES = ["queued", "pending", "in_progress", "success", "failure", "error", "inactive"] as const;
export type DeploymentState = (typeof DEPLOYMENT_STATES)[number];
const FINAL: readonly string[] = ["success", "failure", "error", "inactive"];
/** Commits one deployment may bring for R8: three pages of GitHub's comparison. */
const COMPARE_PAGES = 3;

const seconds = (date: string | null | undefined, fallback: number) => {
  const value = date ? Date.parse(date) : Number.NaN;
  return Number.isFinite(value) ? Math.floor(value / 1000) : fallback;
};
const isSha = (value: string | null | undefined) => /^[0-9a-f]{40}$/i.test(value ?? "");

/** An https URL to link, never one with credentials; GitHub's own pages (an Actions log) are not an app's address. */
function appUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.hostname === "github.com") return null;
    const text = url.toString();
    return (url.pathname === "/" && !url.search && !url.hash ? text.slice(0, -1) : text).slice(0, 500);
  } catch {
    return null;
  }
}

const logUrl = (status: GithubDeploymentStatus | null) => {
  const candidate = status?.log_url || status?.target_url;
  return candidate?.startsWith("https://") ? candidate.slice(0, 500) : null;
};

/** The pull request a deployment names in its payload ({ "pr": 12 }), as the platform's workflow sets it (E4). */
function pullOfPayload(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const value = (payload as Record<string, unknown>).pr ?? (payload as Record<string, unknown>).pull_request;
  return Number.isInteger(value) && Number(value) > 0 ? Number(value) : null;
}

/** The apps of the project's manifest, or null while it has none and apps are observed. */
export async function knownApps(env: Env, project: EnvProject): Promise<KnownApps> {
  const { results } = await env.DB.prepare("SELECT app, vercel_project FROM project_apps WHERE tenant_id = ? AND project_id = ? AND source = 'manifest' ORDER BY position")
    .bind(project.tenantId, project.projectId).all<{ app: string; vercel_project: string | null }>();
  return results.length ? results.map((row) => ({ id: row.app, vercelProject: row.vercel_project })) : null;
}

async function factsOf(env: Env, project: EnvProject, deployment: GithubDeployment): Promise<DeploymentFacts> {
  const ref = deployment.ref ?? null;
  const sha = deployment.sha.toLowerCase();
  const head = await env.DB.prepare("SELECT sha FROM git_refs WHERE tenant_id = ? AND project_id = ? AND kind = 'branch' AND name = ?")
    .bind(project.tenantId, project.projectId, project.integration).first<{ sha: string }>();
  let pull = pullOfPayload(deployment.payload);
  if (!pull) {
    // A branch names its open pull request; a commit (Vercel deploys by SHA) the pull request whose head it was.
    const row = ref && !isSha(ref)
      ? await env.DB.prepare("SELECT number FROM pull_requests WHERE tenant_id = ? AND project_id = ? AND head_ref = ? AND state = 'open' ORDER BY number DESC LIMIT 1")
          .bind(project.tenantId, project.projectId, ref).first<{ number: number }>()
      : // Not the release pull request of the integration branch itself: its head is the dev stage.
        await env.DB.prepare("SELECT number FROM pull_requests WHERE tenant_id = ? AND project_id = ? AND head_sha = ? AND (head_ref IS NULL OR head_ref <> ?) ORDER BY number DESC LIMIT 1")
          .bind(project.tenantId, project.projectId, sha, project.integration).first<{ number: number }>();
    pull = row ? Number(row.number) : null;
  }
  return { environment: deployment.environment ?? "", pull, integrationHead: ref === project.integration || head?.sha === sha };
}

interface DeploymentRow {
  id: number;
  environment: string;
  app: string | null;
  slot: string | null;
  stage: string | null;
  sha: string;
  ref: string | null;
  pull_number: number | null;
  integration_head: number;
  state: DeploymentState;
  url: string | null;
  updated_at: number;
  linked_at: number | null;
}

const ENVIRONMENT_STATE: Record<DeploymentState, "pending" | "active" | "failed" | "inactive"> = {
  queued: "pending",
  pending: "pending",
  in_progress: "pending",
  success: "active",
  failure: "failed",
  error: "failed",
  inactive: "inactive",
};

/** One slot from its newest deployments: their state and commit, the newest URL of a successful one. */
async function refreshSlot(env: Env, project: EnvProject, app: string, slot: string): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT id, environment, stage, sha, ref, pull_number, state, url FROM deployments WHERE tenant_id = ? AND project_id = ? AND app = ? AND slot = ? ORDER BY id DESC LIMIT 20",
  ).bind(project.tenantId, project.projectId, app, slot).all<Pick<DeploymentRow, "id" | "environment" | "stage" | "sha" | "ref" | "pull_number" | "state" | "url">>();
  const latest = results[0];
  if (!latest?.stage) {
    await env.DB.prepare("DELETE FROM environments WHERE tenant_id = ? AND project_id = ? AND app = ? AND slot = ?").bind(project.tenantId, project.projectId, app, slot).run();
    return;
  }
  const url = results.find((row) => row.url && (row.state === "success" || row.state === "inactive"))?.url ?? latest.url ?? null;
  await env.DB.prepare(
    `INSERT INTO environments (tenant_id, project_id, app, slot, stage, environment, url, ref, pull_number, state, deployment_id, sha, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, unixepoch())
     ON CONFLICT (tenant_id, project_id, app, slot) DO UPDATE SET stage = excluded.stage, environment = excluded.environment, url = excluded.url,
       ref = excluded.ref, pull_number = excluded.pull_number, state = excluded.state, deployment_id = excluded.deployment_id, sha = excluded.sha, updated_at = unixepoch()`,
  ).bind(project.tenantId, project.projectId, app, slot, latest.stage, latest.environment, url, latest.ref, latest.pull_number, ENVIRONMENT_STATE[latest.state], latest.id, latest.sha).run();
}

/** Without a manifest the apps are what the deployments' names tell; with one, observed apps go. */
async function syncObservedApps(env: Env, project: EnvProject, apps: KnownApps): Promise<void> {
  if (apps) {
    await env.DB.prepare("DELETE FROM project_apps WHERE tenant_id = ? AND project_id = ? AND source = 'observed'").bind(project.tenantId, project.projectId).run();
    return;
  }
  const { results } = await env.DB.prepare("SELECT DISTINCT app FROM deployments WHERE tenant_id = ? AND project_id = ? AND app IS NOT NULL AND slot IS NOT NULL ORDER BY app LIMIT 90")
    .bind(project.tenantId, project.projectId).all<{ app: string }>();
  const observed = results.map((row) => row.app);
  const statements: SqlStatement[] = [
    env.DB.prepare(`DELETE FROM project_apps WHERE tenant_id = ? AND project_id = ? AND source = 'observed'${observed.length ? ` AND app NOT IN (${placeholdersFor(observed)})` : ""}`)
      .bind(project.tenantId, project.projectId, ...observed),
    ...observed.map((app) =>
      env.DB.prepare("INSERT INTO project_apps (tenant_id, project_id, app, source) VALUES (?, ?, ?, 'observed') ON CONFLICT (tenant_id, project_id, app) DO NOTHING")
        .bind(project.tenantId, project.projectId, app),
    ),
  ];
  await env.DB.batch(statements);
}

const factsOfRow = (row: Pick<DeploymentRow, "environment" | "pull_number" | "integration_head">): DeploymentFacts => ({
  environment: row.environment,
  pull: row.pull_number === null ? null : Number(row.pull_number),
  integrationHead: Boolean(row.integration_head),
});

/** Places a stored deployment again with the apps known now; true when its slot changed. */
async function place(env: Env, project: EnvProject, row: DeploymentRow, apps: KnownApps): Promise<{ before: Placement | null; after: Placement | null }> {
  const after = placeDeployment(factsOfRow(row), apps);
  const before = row.app && row.stage ? { app: row.app, stage: row.stage as Placement["stage"], slot: row.slot } : null;
  if (before?.app !== after?.app || before?.slot !== after?.slot || before?.stage !== after?.stage) {
    await env.DB.prepare("UPDATE deployments SET app = ?, slot = ?, stage = ? WHERE tenant_id = ? AND project_id = ? AND id = ?")
      .bind(after?.app ?? null, after?.slot ?? null, after?.stage ?? null, project.tenantId, project.projectId, row.id).run();
  }
  return { before, after };
}

/**
 * Stores a deployment and its status (null for the `deployment` event, before any status), places it, refreshes its
 * slot and, once it succeeded on dev or production, links its tickets. Returns the tickets newly linked.
 */
export async function recordDeployment(env: Env, project: EnvProject, deployment: GithubDeployment, status: GithubDeploymentStatus | null, reader: RepoReader | null): Promise<{ taskIds: string[]; slot: string | null; state: DeploymentState }> {
  const now = Math.floor(Date.now() / 1000);
  const created = seconds(deployment.created_at, now);
  const state = DEPLOYMENT_STATES.find((value) => value === status?.state) ?? "pending";
  // A status counts from its own time, the bare deployment from its creation: a late `deployment` event never undoes a status.
  const at = status ? seconds(status.created_at, now) : created;
  const facts = await factsOf(env, project, deployment);
  await env.DB.prepare(
    `INSERT INTO deployments (tenant_id, project_id, id, environment, sha, ref, pull_number, integration_head, state, url, log_url, creator_login, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, project_id, id) DO UPDATE SET
       pull_number = COALESCE(deployments.pull_number, excluded.pull_number),
       integration_head = CASE WHEN deployments.integration_head = 1 OR excluded.integration_head = 1 THEN 1 ELSE 0 END,
       state = CASE WHEN excluded.updated_at >= deployments.updated_at THEN excluded.state ELSE deployments.state END,
       url = COALESCE(excluded.url, deployments.url),
       log_url = COALESCE(excluded.log_url, deployments.log_url),
       updated_at = CASE WHEN excluded.updated_at > deployments.updated_at THEN excluded.updated_at ELSE deployments.updated_at END`,
  ).bind(
    project.tenantId, project.projectId, deployment.id, (deployment.environment ?? "").slice(0, 120), deployment.sha.toLowerCase(), deployment.ref?.slice(0, 200) ?? null,
    facts.pull, facts.integrationHead ? 1 : 0, state, appUrl(status?.environment_url) ?? appUrl(status?.target_url), logUrl(status), deployment.creator?.login ?? null, created, at,
  ).run();
  const row = await env.DB.prepare(
    "SELECT id, environment, app, slot, stage, sha, ref, pull_number, integration_head, state, url, updated_at, linked_at FROM deployments WHERE tenant_id = ? AND project_id = ? AND id = ?",
  ).bind(project.tenantId, project.projectId, deployment.id).first<DeploymentRow>();
  if (!row) return { taskIds: [], slot: null, state };
  const apps = await knownApps(env, project);
  const { before, after } = await place(env, project, row, apps);
  if (before?.slot && (before.app !== after?.app || before.slot !== after?.slot)) await refreshSlot(env, project, before.app, before.slot);
  if (after?.slot) await refreshSlot(env, project, after.app, after.slot);
  if (!apps && after && after.app !== before?.app) await syncObservedApps(env, project, apps);
  const placed = { ...row, app: after?.app ?? null, slot: after?.slot ?? null, stage: after?.stage ?? null };
  const taskIds = reader ? await linkDeployment(env, project, placed, reader) : [];
  return { taskIds, slot: after?.slot ?? null, state: row.state };
}

/** The commits a deployment brought: GitHub's comparison with the previous successful one of its slot. */
async function broughtCommits(env: Env, project: EnvProject, row: DeploymentRow, reader: RepoReader): Promise<string[]> {
  const previous = await env.DB.prepare(
    `SELECT sha FROM deployments WHERE tenant_id = ? AND project_id = ? AND app = ? AND slot = ? AND id < ? AND (linked_at IS NOT NULL OR state = 'success')
      ORDER BY id DESC LIMIT 1`,
  ).bind(project.tenantId, project.projectId, row.app, row.slot, row.id).first<{ sha: string }>();
  const repo = encodePath(project.repo);
  if (!previous) {
    // The first deployment the platform sees: the latest hundred commits behind it, not the whole history.
    const list = await reader.get<{ sha: string }[]>(`/repos/${repo}/commits?sha=${row.sha}&per_page=100`);
    return (list ?? []).map((commit) => commit.sha.toLowerCase());
  }
  if (previous.sha === row.sha) return [];
  const shas: string[] = [];
  for (let page = 1; page <= COMPARE_PAGES; page += 1) {
    const comparison = await reader.get<{ status?: string; commits?: { sha: string }[] }>(`/repos/${repo}/compare/${previous.sha}...${row.sha}?per_page=100&page=${page}`);
    // A rollback brings nothing new; what it took away stays linked to the deployments that brought it.
    if (!comparison || comparison.status === "behind" || comparison.status === "identical") break;
    shas.push(...(comparison.commits ?? []).map((commit) => commit.sha.toLowerCase()));
    if ((comparison.commits ?? []).length < 100) break;
  }
  return shas;
}

/** R8: links a successful dev or production deployment to the tickets of its commits and their pull requests. */
async function linkDeployment(env: Env, project: EnvProject, row: DeploymentRow, reader: RepoReader): Promise<string[]> {
  if (row.state !== "success" || row.linked_at !== null || (row.stage !== "dev" && row.stage !== "production") || !row.slot) return [];
  let shas: string[];
  try {
    shas = await broughtCommits(env, project, row, reader);
  } catch (error) {
    if (!(error instanceof TraceGithubError)) throw error;
    // Left unlinked: the cron's reconciliation links it later.
    console.warn("[environments] commits of a deployment not read", project.projectId, row.id, error.message);
    return [];
  }
  const links = new Map<string, string>();
  for (const part of inChunks(shas)) {
    const commits = await env.DB.prepare(`SELECT task_id, source FROM work_links WHERE tenant_id = ? AND project_id = ? AND kind = 'commit' AND ref IN (${placeholdersFor(part)})`)
      .bind(project.tenantId, project.projectId, ...part).all<{ task_id: string; source: string }>();
    for (const link of commits.results) if (!links.has(link.task_id)) links.set(link.task_id, link.source);
    // A squash merge's commit may name no ticket; its pull request does.
    const pulls = await env.DB.prepare(
      `SELECT w.task_id, w.source FROM pull_requests p JOIN work_links w ON w.tenant_id = p.tenant_id AND w.project_id = p.project_id AND w.kind = 'pull_request' AND w.ref = CAST(p.number AS TEXT)
        WHERE p.tenant_id = ? AND p.project_id = ? AND p.merge_commit_sha IN (${placeholdersFor(part)})`,
    ).bind(project.tenantId, project.projectId, ...part).all<{ task_id: string; source: string }>();
    for (const link of pulls.results) if (!links.has(link.task_id)) links.set(link.task_id, link.source);
  }
  const statements: SqlStatement[] = [...links].map(([taskId, source]) =>
    env.DB.prepare(
      `INSERT INTO work_links (id, tenant_id, task_id, project_id, kind, ref, action, source) VALUES (?, ?, ?, ?, 'deployment', ?, 'ref', ?)
       ON CONFLICT (tenant_id, task_id, kind, project_id, ref, action) DO NOTHING`,
    ).bind(crypto.randomUUID(), project.tenantId, taskId, project.projectId, String(row.id), source),
  );
  statements.push(env.DB.prepare("UPDATE deployments SET linked_at = unixepoch() WHERE tenant_id = ? AND project_id = ? AND id = ?").bind(project.tenantId, project.projectId, row.id));
  for (let start = 0; start < statements.length; start += 50) await env.DB.batch(statements.slice(start, start + 50));
  return [...links.keys()];
}

/** Every stored deployment placed again, after the manifest changed: slots move, observed apps come or go. */
export async function placeAll(env: Env, project: EnvProject): Promise<void> {
  const apps = await knownApps(env, project);
  const { results } = await env.DB.prepare(
    "SELECT id, environment, app, slot, stage, sha, ref, pull_number, integration_head, state, url, updated_at, linked_at FROM deployments WHERE tenant_id = ? AND project_id = ? ORDER BY id DESC LIMIT 500",
  ).bind(project.tenantId, project.projectId).all<DeploymentRow>();
  const slots = new Map<string, { app: string; slot: string }>();
  for (const row of results) {
    const { before, after } = await place(env, project, row, apps);
    for (const placed of [before, after]) if (placed?.slot) slots.set(`${placed.app}\u0000${placed.slot}`, { app: placed.app, slot: placed.slot });
  }
  // Slots of apps that are gone, or rows no deployment backs any more.
  const { results: stale } = await env.DB.prepare("SELECT app, slot FROM environments WHERE tenant_id = ? AND project_id = ?")
    .bind(project.tenantId, project.projectId).all<{ app: string; slot: string }>();
  for (const row of stale) slots.set(`${row.app}\u0000${row.slot}`, row);
  for (const { app, slot } of slots.values()) await refreshSlot(env, project, app, slot);
  await syncObservedApps(env, project, apps);
}

/**
 * The reconciliation in the cron: GitHub's latest deployments, the two newest of each environment with their status
 * when the mirror does not have them final, then one successful deployment that still waits for its tickets.
 */
export async function syncDeployments(env: Env, project: EnvProject, reader: RepoReader): Promise<number> {
  if (reader.left() < 2) return 0;
  const list = await reader.get<GithubDeployment[]>(`/repos/${encodePath(project.repo)}/deployments?per_page=30`);
  if (!list?.length) return 0;
  const ids = list.map((deployment) => deployment.id);
  const { results } = await env.DB.prepare(`SELECT id, state FROM deployments WHERE tenant_id = ? AND project_id = ? AND id IN (${placeholdersFor(ids)})`)
    .bind(project.tenantId, project.projectId, ...ids).all<{ id: number; state: string }>();
  const known = new Map(results.map((row) => [Number(row.id), row.state]));
  const perEnvironment = new Map<string, number>();
  let recorded = 0;
  for (const deployment of [...list].sort((a, b) => b.id - a.id)) {
    const name = deployment.environment ?? "";
    const seen = perEnvironment.get(name) ?? 0;
    perEnvironment.set(name, seen + 1);
    if (seen >= 2 || FINAL.includes(known.get(deployment.id) ?? "")) continue;
    if (reader.left() < 2) break;
    const statuses = await reader.get<GithubDeploymentStatus[]>(`/repos/${encodePath(project.repo)}/deployments/${deployment.id}/statuses?per_page=1`);
    await recordDeployment(env, project, deployment, statuses?.[0] ?? null, reader);
    recorded += 1;
  }
  const waiting = await env.DB.prepare(
    `SELECT id, environment, app, slot, stage, sha, ref, pull_number, integration_head, state, url, updated_at, linked_at FROM deployments
      WHERE tenant_id = ? AND project_id = ? AND state = 'success' AND linked_at IS NULL AND stage IN ('dev', 'production') ORDER BY id DESC LIMIT 1`,
  ).bind(project.tenantId, project.projectId).first<DeploymentRow>();
  if (waiting && reader.left() >= 2) await linkDeployment(env, project, waiting, reader);
  return recorded;
}
