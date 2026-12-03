import type { Env } from "../env.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { encodePath, repoReader, TraceGithubError } from "./github.ts";
import { taskKey } from "./keys.ts";
import { ruleProject } from "./policy.ts";

/**
 * How the tracing of one project stands (ADR 0062, H4; plan 14.3): the latest webhook, the integration branch's head at
 * GitHub and in the mirror, the inbox's failed and dead deliveries of its repository, the closings that wait on CI and
 * the catch-up's last error, and whether the manifest of the environments reads (ADR 0063). The API decides what is
 * wrong, so the CLI, the deploy's smoke and the office (N6) show the same: `problems` make it unhealthy, `warnings`
 * only need a look.
 *
 * The inbox belongs to the platform and knows repositories, not tenants: every tenant with the repository sees how
 * many of its deliveries failed, only the platform's owner sees their errors and ids (to retry or dismiss them).
 */
export interface GitHealth {
  ok: boolean;
  problems: string[];
  warnings: string[];
  project: { id: string; key: string | null; repo: string; integration: string };
  webhook: { lastAt: number | null; lastEvent: string | null };
  head: { branch: string; github: string | null; mirror: string | null; mirrorAt: number | null; error: string | null };
  inbox: { failed: number; dead: number; lastError: string | null; deliveries: { id: string; event: string; state: string; error: string | null; at: number }[] };
  closings: { waiting: number; failed: number; oldestAge: number | null; items: { key: string | null; title: string; rule: string; ciSha: string | null; state: string; age: number }[] };
  sync: { done: boolean; commits: number; error: string | null; at: number } | null;
  /** The manifest's last reading and the newest deployment the mirror has (ADR 0063, E1). */
  environments: { manifest: string | null; error: string | null; lastDeploymentAt: number | null };
}

/** A closing that waited this long without CI deserves a look; the cron asks after five minutes (H3). */
export const LONG_WAIT_SECONDS = 30 * 60;

const short = (sha: string | null) => sha?.slice(0, 7) ?? "–";

/** null when the project does not exist, is not active or has no repository. */
export async function gitHealth(env: Env, tenantId: string, projectId: string): Promise<GitHealth | null> {
  const project = await ruleProject(env, tenantId, projectId);
  if (!project) return null;
  const repo = project.repo.toLowerCase();
  const now = Math.floor(Date.now() / 1000);

  const owner = tenantId === OWNER_TENANT;
  const [key, webhook, inbox, troubled, mirror, sync, counts, items, manifest, deployment] = await Promise.all([
    env.DB.prepare("SELECT key FROM projects WHERE tenant_id = ? AND id = ?").bind(tenantId, projectId).first<{ key: string | null }>(),
    // The inbox belongs to the platform; a project sees the deliveries of its own repository only.
    env.DB.prepare("/* tenant:platform */ SELECT event, received_at FROM github_inbox WHERE repo = ? ORDER BY received_at DESC LIMIT 1").bind(repo).first<{ event: string; received_at: number }>(),
    env.DB.prepare("/* tenant:platform */ SELECT state, COUNT(*) AS n FROM github_inbox WHERE repo = ? AND state IN ('failed', 'dead') GROUP BY state").bind(repo).all<{ state: string; n: number }>(),
    env.DB.prepare(
      "/* tenant:platform */ SELECT delivery_id, event, state, last_error, received_at FROM github_inbox WHERE repo = ? AND state IN ('failed', 'dead') ORDER BY received_at DESC LIMIT ?",
    ).bind(repo, owner ? 5 : 0).all<{ delivery_id: string; event: string; state: string; last_error: string | null; received_at: number }>(),
    env.DB.prepare("SELECT sha, updated_at FROM git_refs WHERE tenant_id = ? AND project_id = ? AND kind = 'branch' AND name = ?").bind(tenantId, projectId, project.integration).first<{ sha: string; updated_at: number }>(),
    env.DB.prepare("SELECT done, commits, error, updated_at FROM git_sync_state WHERE tenant_id = ? AND project_id = ? AND ref = ?").bind(tenantId, projectId, project.integration)
      .first<{ done: number; commits: number; error: string | null; updated_at: number }>(),
    env.DB.prepare("SELECT state, COUNT(*) AS n, MIN(created_at) AS oldest FROM trace_rules WHERE tenant_id = ? AND project_id = ? AND state IN ('pending', 'failed') GROUP BY state")
      .bind(tenantId, projectId).all<{ state: string; n: number; oldest: number }>(),
    env.DB.prepare(
      `SELECT r.rule, r.ci_sha, r.state, r.created_at, t.number, t.title FROM trace_rules r JOIN tasks t ON t.tenant_id = r.tenant_id AND t.id = r.task_id
        WHERE r.tenant_id = ? AND r.project_id = ? AND r.state IN ('pending', 'failed') ORDER BY r.created_at LIMIT 20`,
    ).bind(tenantId, projectId).all<{ rule: string; ci_sha: string | null; state: string; created_at: number; number: number | null; title: string }>(),
    env.DB.prepare("SELECT state, error FROM project_manifests WHERE tenant_id = ? AND project_id = ?").bind(tenantId, projectId).first<{ state: string; error: string | null }>(),
    env.DB.prepare("SELECT MAX(updated_at) AS at FROM deployments WHERE tenant_id = ? AND project_id = ?").bind(tenantId, projectId).first<{ at: number | null }>(),
  ]);

  let github: string | null = null;
  let error: string | null = null;
  try {
    const reader = await repoReader(env, tenantId, project.repo, 2);
    const branch = await reader.get<{ commit?: { sha?: string } }>(`/repos/${encodePath(project.repo)}/branches/${encodePath(project.integration)}`);
    github = branch?.commit?.sha?.toLowerCase() ?? null;
    if (!branch) error = `${project.integration} gibt es bei GitHub nicht.`;
  } catch (failure) {
    if (!(failure instanceof TraceGithubError)) throw failure;
    error = failure.message;
  }

  const inboxCount = (state: string) => Number(inbox.results.find((row) => row.state === state)?.n ?? 0);
  const waiting = counts.results.find((row) => row.state === "pending");
  const health: GitHealth = {
    ok: true,
    problems: [],
    warnings: [],
    project: { id: projectId, key: key?.key ?? null, repo: project.repo, integration: project.integration },
    webhook: { lastAt: webhook?.received_at ?? null, lastEvent: webhook?.event ?? null },
    head: { branch: project.integration, github, mirror: mirror?.sha ?? null, mirrorAt: mirror?.updated_at ?? null, error },
    inbox: {
      failed: inboxCount("failed"),
      dead: inboxCount("dead"),
      lastError: troubled.results[0]?.last_error ?? null,
      deliveries: troubled.results.map((row) => ({ id: row.delivery_id, event: row.event, state: row.state, error: row.last_error, at: row.received_at })),
    },
    closings: {
      waiting: Number(waiting?.n ?? 0),
      failed: Number(counts.results.find((row) => row.state === "failed")?.n ?? 0),
      oldestAge: waiting ? now - Number(waiting.oldest) : null,
      items: items.results.map((row) => ({ key: taskKey(key?.key, row.number), title: row.title, rule: row.rule, ciSha: row.ci_sha, state: row.state, age: now - row.created_at })),
    },
    sync: sync ? { done: Boolean(sync.done), commits: sync.commits, error: sync.error, at: sync.updated_at } : null,
    environments: { manifest: manifest?.state ?? null, error: manifest?.error ?? null, lastDeploymentAt: deployment?.at === null || deployment?.at === undefined ? null : Number(deployment.at) },
  };

  if (health.inbox.dead) health.problems.push(`${health.inbox.dead} Zustellung(en) von GitHub aufgegeben (dead)`);
  if (github && !health.head.mirror) health.problems.push(`Der Spiegel kennt ${project.integration} nicht (GitHub: ${short(github)})`);
  else if (github && health.head.mirror !== github) health.problems.push(`Spiegel nicht auf dem Stand: ${project.integration} bei GitHub ${short(github)}, im Spiegel ${short(health.head.mirror)}`);
  if (error) health.warnings.push(`GitHub nicht gefragt: ${error}`);
  if (health.inbox.failed) health.warnings.push(`${health.inbox.failed} Zustellung(en) gescheitert, der Cron versucht es erneut`);
  if (health.closings.oldestAge !== null && health.closings.oldestAge > LONG_WAIT_SECONDS) {
    health.warnings.push(`Ein Abschluss wartet seit ${Math.round(health.closings.oldestAge / 60)} Minuten auf CI`);
  }
  if (health.sync?.error) health.warnings.push(`Einlesen: ${health.sync.error}`);
  if (health.environments.manifest === "invalid") health.warnings.push(`.github/platform.json fehlerhaft: ${health.environments.error ?? "unbekannt"}`);
  if (!health.webhook.lastAt) health.warnings.push("Noch kein Webhook von GitHub angekommen");
  health.ok = health.problems.length === 0;
  return health;
}
