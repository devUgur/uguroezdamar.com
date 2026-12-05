import { type AgentDefinition, roleFromFile } from "../core/agent.ts";
import { ROLE_FILES, RULE_FILES } from "../definitions.generated.ts";

/**
 * The staff. A role is a file: `apps/api/definitions/agents/<id>/AGENT.md` with its name, model alias, tools and the
 * text of its prompt (audit of 02.12.2026, step 3). A new role is a new file plus a row in the `agents` table for its
 * desk and budget; `pnpm --filter @ugur/api definitions` turns the files into the module read here, and a test fails
 * when that module is older than the files. The contract is core/agent.ts (ADR 0056, A2).
 */
export type { AgentDefinition } from "../core/agent.ts";

export const AGENTS: Record<string, AgentDefinition> = Object.fromEntries(ROLE_FILES.map((file) => [file.id, roleFromFile(file, RULE_FILES)]));
