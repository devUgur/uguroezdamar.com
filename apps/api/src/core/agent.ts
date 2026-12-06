import type { ToolName } from "../tools/names.ts";

/**
 * One contract for every role (agent architecture audit, A2; the pattern of Mastra's Agent). A role is a file in the
 * repository: its instructions, model alias and tools (apps/api/definitions/agents, read through agents/registry.ts).
 * What a person sets per employee (model, budget, limits) stays data in `agent_settings` and `agent_policies`; one
 * role still has one row in `agents` (ADR 0048).
 */
export interface PromptContext {
  /** owner/name, empty on the company level. */
  repo: string;
  projectName: string;
  /** Notes of the project (memory_save), newest first. */
  memories: string[];
}

export interface AgentDefinition {
  id: string;
  name: string;
  /** One line for the office view. */
  summary: string;
  modelAlias: string;
  tools: readonly ToolName[];
  /** False: the project's notes stay out of the prompt (the reviewer judges without them). */
  useProjectMemory?: boolean;
  systemPrompt: (context: PromptContext) => string;
}

/** Where a role works: the project of the conversation, or the company level without a repository. */
export const where = (repo: string, projectName: string) =>
  repo ? `im Projekt "${projectName}" (Repository ${repo})` : "auf Firmenebene (kein Repository; lesen mit repo=owner/name)";

/** A role as its file gives it (definitions.generated.ts): the text with its placeholders, shared rules by name. */
export interface RoleSource {
  id: string;
  name: string;
  summary: string;
  modelAlias: string;
  tools: readonly ToolName[];
  rules: string | null;
  notes: string | null;
  projectNotes: boolean;
  body: string;
}

/**
 * Fills a role's text for one conversation. Three placeholders ({{repo}}, {{project}}, {{where}}) and one condition:
 * {{#repo}}…{{/repo}} stays inside a project, {{^repo}}…{{/repo}} on the company level. Nothing else is understood,
 * so a typo stays visible in the prompt instead of silently vanishing.
 */
export function fillRole(body: string, context: Pick<PromptContext, "repo" | "projectName">): string {
  return body
    .replace(/\{\{([#^])repo\}\}([\s\S]*?)\{\{\/repo\}\}/g, (_match, kind: string, inner: string) => ((kind === "#") === Boolean(context.repo) ? inner : ""))
    .replaceAll("{{where}}", where(context.repo, context.projectName))
    .replaceAll("{{repo}}", context.repo)
    .replaceAll("{{project}}", context.projectName);
}

/** A role from its file: the text, then the shared rules it names, then the project's notes under its heading. */
export function roleFromFile(file: RoleSource, rules: Readonly<Record<string, readonly string[]>>): AgentDefinition {
  const shared = file.rules ? rules[file.rules] : undefined;
  if (file.rules && !shared) throw new Error(`Rolle ${file.id}: Regeln „${file.rules}“ fehlen.`);
  return {
    id: file.id,
    name: file.name,
    summary: file.summary,
    modelAlias: file.modelAlias,
    tools: [...new Set(file.tools)],
    ...(file.projectNotes ? {} : { useProjectMemory: false }),
    systemPrompt: (context) =>
      [
        fillRole(file.body, context),
        ...(shared ? ["", "Regeln:", ...shared.map((rule) => `- ${rule}`)] : []),
        ...(file.notes && file.projectNotes && context.memories.length ? ["", file.notes, ...context.memories.map((memory) => `- ${memory}`)] : []),
      ].join("\n"),
  };
}
