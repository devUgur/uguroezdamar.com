import type { Env } from "../../env.ts";

export interface RepoProject {
  id: string;
  tenant_id: string;
  repo: string;
  default_branch: string;
  write_mode: string;
}

/** What a handler answers GitHub with; the receiver marks the delivery as seen afterwards. */
export interface EventResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * The active projects of a repository that the sending installation may touch: tenants that connected it, and the
 * owner with the app installed by hand (no installation record). The one tenant check of every repository event.
 */
export async function projectsForRepo(env: Env, repo: string, installationId: number | undefined): Promise<RepoProject[]> {
  const { results } = await env.DB.prepare(
    `/* tenant:platform */ SELECT id, tenant_id, repo, default_branch, write_mode
       FROM projects
      WHERE lower(repo) = ? AND status = 'active'
        AND (tenant_id IN (SELECT tenant_id FROM tenant_installations WHERE installation_id = ? AND status = 'active')
             OR (tenant_id = 'owner' AND NOT EXISTS (SELECT 1 FROM tenant_installations WHERE installation_id = ?)))`,
  )
    .bind(repo.toLowerCase(), installationId ?? -1, installationId ?? -1)
    .all<RepoProject>();
  return results;
}

/** The branch agents integrate into: dev for dev-first projects, else the default branch. */
export const integrationBranch = (project: Pick<RepoProject, "write_mode" | "default_branch">) => (project.write_mode === "dev-first" ? "dev" : project.default_branch || "main");
