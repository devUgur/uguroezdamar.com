import type { Env } from "../env.ts";
import type { ToolSpec } from "../models/port.ts";
import type { SubrequestBudget } from "../runtime/budget.ts";

export interface ToolContext {
  env: Env;
  /** The tenant the run belongs to: tools only see and change this tenant's projects and memories. */
  tenantId: string;
  agentId: string;
  /** Chat thread of the run, when there is one; workstation runs record their events under it. */
  threadId?: string;
  projectId: string;
  /** The task this run works on, when it is a task run (board start or workflow step). */
  taskId?: string;
  /** owner/name of the repository the project lives in. */
  repo: string;
  /** External calls left in this invocation; take() before every fetch. */
  budget: SubrequestBudget;
  /**
   * Call with the private repositories (owner/name) before their content reaches the model. The thread remembers
   * them for good: as long as one of them is a strict project or no project at all, only models that do not
   * evaluate requests answer (ADR 0033). Repositories whose project the owner set to "open" do not restrict it.
   */
  markPrivate?: (repos: string[]) => Promise<void>;
}

/**
 * ToolPort: what an agent can do in the world. Tools that change something outside the system set
 * `requiresApproval` ("this tool writes"). Whether a call then waits for Ugur is decided by the policy engine from
 * the action's class and the project's autonomy (src/policy/, ADR 0040 P2); an uncatalogued writing tool always waits.
 */
export interface Tool {
  spec: ToolSpec;
  requiresApproval?: boolean;
  /** Only within a project (its repository): on the company level the policy engine refuses the call. */
  requiresProject?: boolean;
  run(args: Record<string, unknown>, context: ToolContext): Promise<unknown>;
  /**
   * Checks the arguments before the policy and any approval: a call that cannot work returns its problem to the model
   * at once, instead of asking Ugur to approve it (durchstich-plan.md, D0). Null when the call is complete.
   */
  check?(args: Record<string, unknown>): string | null;
  /**
   * The result when the call would change nothing, because what it asks for is already there; null otherwise. Only
   * reads. Asked before the policy, so Ugur never has to approve something that has already happened.
   */
  already?(args: Record<string, unknown>, context: ToolContext): Promise<unknown>;
}

export class ToolInputError extends Error {}

export function str(args: Record<string, unknown>, key: string, fallback?: string): string {
  const value = args[key];
  if (typeof value === "string" && value.length > 0) return value;
  if (fallback !== undefined) return fallback;
  throw new ToolInputError(`Argument "${key}" fehlt oder ist kein Text.`);
}
