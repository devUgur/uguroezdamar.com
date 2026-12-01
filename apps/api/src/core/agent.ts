import type { ToolName } from "../tools/names.ts";

/**
 * One contract for every role (agent architecture audit, A2; the pattern of Mastra's Agent). A role is code: its
 * instructions, model alias and tools, versioned with the repository. What a person sets per employee (model, budget,
 * limits) stays data in `agent_settings` and `agent_policies`; one role still has one row in `agents` (ADR 0048).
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

export interface RoleSpec {
  id: string;
  name: string;
  summary: string;
  modelAlias: string;
  tools: readonly ToolName[];
  useProjectMemory?: boolean;
  /** What this role does, one rule per line; the rules every role shares are added after them. */
  duties: (context: PromptContext) => string[];
  /** The rules every role of the delivery team shares, added below the duties. */
  rules: readonly string[];
}

/** Where a role works: the project of the conversation, or the company level without a repository. */
export const where = (repo: string, projectName: string) =>
  repo ? `im Projekt "${projectName}" (Repository ${repo})` : "auf Firmenebene (kein Repository; lesen mit repo=owner/name)";

/** The prompt of a role: its duties, the shared rules, then the project's notes. Stable parts first, for the prompt cache. */
export function rolePrompt(duties: string[], rules: readonly string[], memories: string[]): string {
  return [...duties, "", "Regeln:", ...rules.map((rule) => `- ${rule}`), ...(memories.length ? ["", "Notizen:", ...memories.map((memory) => `- ${memory}`)] : [])].join("\n");
}

/** A role of the delivery team. Its tools are listed once, without doubles. */
export function defineAgent(spec: RoleSpec): AgentDefinition {
  return {
    id: spec.id,
    name: spec.name,
    summary: spec.summary,
    modelAlias: spec.modelAlias,
    tools: [...new Set(spec.tools)],
    ...(spec.useProjectMemory === false ? { useProjectMemory: false } : {}),
    systemPrompt: (context) => rolePrompt(spec.duties(context), spec.rules, context.memories),
  };
}

/**
 * A role whose prompt is written as a whole (chef, reviewer): its wording is measured and guarded by
 * tests/api-prompt-budget.test.ts, so it is not assembled from shared parts.
 */
export function defineCustomAgent(definition: AgentDefinition): AgentDefinition {
  return { ...definition, tools: [...new Set(definition.tools)] };
}
