import { effectivePolicy } from "../projects/policy.ts";
import type { Tool } from "./port.ts";
import type { SqlPort } from "../platform/ports.ts";
import { createRepository, listRepositories, registerProject } from "../projects/repositories.ts";
import { z } from "zod";
import { defineTool, text } from "../core/tool.ts";

const listProjects = defineTool({
  name: "projects_list",
  description: "Registrierte Projekte mit Sichtbarkeit und Schreibregel (nicht alle Repositories: dafür github_repositories_list).",
  input: z.object({}),
  async run(_args, context) {
    const { results } = await context.env.DB.prepare(
      "SELECT id, name, repo, domain, visibility, default_branch AS defaultBranch, write_mode AS writeMode FROM projects WHERE tenant_id = ? AND status = 'active' ORDER BY name",
    )
      .bind(context.tenantId)
      .all();
    return { count: results.length, projects: results };
  },
});

const listGithubRepositories = defineTool({
  name: "github_repositories_list",
  description: "Alle Repositories des Kontos und ob sie registriert sind. Nur lesend.",
  input: z.object({}),
  async run(_args, context) {
    const repositories = (await listRepositories(context.env, context.tenantId, () => context.budget.take())).filter((repo) => !repo.archived);
    // Private repositories whose content Ugur has not opened to evaluating providers stay out of the model's sight:
    // only their number is reported. Listing them by name would mark this thread private and lock it to strict models
    // (durchstich-plan.md, D4). Opened ones are shown like public ones.
    const { results } = await context.env.DB.prepare("SELECT lower(repo) AS repo, visibility, model_policy FROM projects WHERE tenant_id = ? AND status = 'active' AND repo IS NOT NULL")
      .bind(context.tenantId)
      .all<{ repo: string; visibility: string; model_policy: string | null }>();
    const opened = new Set(results.filter((row) => effectivePolicy(row) === "open").map((row) => row.repo));
    const visible = repositories.filter((repo) => !repo.private || opened.has(repo.fullName.toLowerCase()));
    const hidden = repositories.length - visible.length;
    return {
      total: repositories.length,
      public: repositories.filter((repo) => !repo.private).length,
      private: repositories.filter((repo) => repo.private).length,
      registered: repositories.filter((repo) => repo.projectId).length,
      repositories: visible.map(({ fullName, private: isPrivate, description, projectId }) => ({ fullName, private: isPrivate, description, registeredAs: projectId })),
      ...(hidden ? { hiddenPrivate: hidden, note: `${hidden} private Repositories sind ausgeblendet: Ugur hat ihren Inhalt nicht für auswertende Anbieter freigegeben. Registrieren oder freigeben kann er sie im Portal.` } : {}),
    };
  },
});

const registerProjectTool = defineTool({
  name: "project_register",
  description:
    "Schlägt vor, ein Repository als Projekt zu registrieren, damit Agenten dort schreiben dürfen (agent/…-Branches, per PR). Braucht Ugurs Freigabe.",
  input: z.object({ repo: text().describe("owner/name") }),
  requiresApproval: true,
  async run(args, context) {
    const result = await registerProject(context.env, context.tenantId, args.repo);
    return {
      projectId: result.id,
      created: result.created,
      writeMode: "pr-only",
      hint: "Ugur wechselt im Chat-Kopf auf dieses Projekt; geschrieben wird nur auf agent/…-Branches per Pull Request.",
    };
  },
});

const createRepositoryTool = defineTool({
  name: "repo_create",
  description: "Schlägt ein neues Repository auf Ugurs Konto vor und registriert es; standardmäßig privat. Braucht Ugurs Freigabe.",
  input: z.object({
    name: text().describe("ohne Besitzer"),
    description: z.string().optional(),
    private: z.boolean().optional().describe("Standard true"),
  }),
  requiresApproval: true,
  async run(args, context) {
    return createRepository(context.env, context.tenantId, { name: args.name, description: args.description, private: args.private !== false });
  },
});

const remember = defineTool({
  name: "memory_save",
  description: "Speichert eine dauerhafte Projektnotiz, z. B. eine Entscheidung oder Konvention.",
  // Every note goes into every prompt of the project, so it is as short here as on the owner's route (NOTE_CHARS).
  input: z.object({ content: text().max(1_000, "Höchstens 1.000 Zeichen: eine Notiz ist ein Satz, keine Zusammenfassung.") }),
  async run(args, context) {
    const id = crypto.randomUUID();
    await context.env.DB.prepare("INSERT INTO memories (id, tenant_id, agent_id, project_id, content) VALUES (?, ?, ?, ?, ?)")
      .bind(id, context.tenantId, context.agentId, context.projectId, args.content)
      .run();
    return { saved: id };
  },
});

export async function projectMemories(db: SqlPort, tenantId: string, projectId: string, limit = 30): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT content FROM memories WHERE tenant_id = ? AND project_id = ? ORDER BY created_at DESC LIMIT ?")
    .bind(tenantId, projectId, limit)
    .all<{ content: string }>();
  return results.map((row) => row.content);
}

export const workspaceTools: Tool[] = [listProjects, listGithubRepositories, registerProjectTool, createRepositoryTool, remember];
