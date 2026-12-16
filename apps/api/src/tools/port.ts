import type { ZodObject } from "zod";
import type { Env } from "../env.ts";
import type { ToolSpec } from "../models/port.ts";
import type { SubrequestBudget } from "../runtime/budget.ts";
import type { NextOption } from "../work/choices.ts";
import type { NextStep } from "../work/situation.ts";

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
  /**
   * Call before text that a third party wrote reaches the model (a pull request from a fork or of a foreign bot,
   * tools/foreign.ts): a run that carries the owner's mandate lets it rest from here on (ADR 0073, section 9).
   */
  markForeign?: () => Promise<void>;
  /**
   * The run acts on the owner's own order, and his mandate lets a ticket inherit it (ADR 0073): a ticket this run
   * creates or starts is marked (policy/mandate.ts, markOrdered). Only the Assistent's conversation ever sets it.
   */
  ownerOrder?: boolean;
  /** The order this run follows from (work/order.ts, E12): a ticket it creates or starts is tied to it. */
  orderId?: number | null;
  /**
   * A step that hands in its result with a tool (report_submit, patch_submit; tools/submit.ts) gives it here, in the
   * form the step's text answer would have: it becomes the step's output instead of the run's last text.
   */
  submitResult?: (text: string) => Promise<void>;
  /** The choice that goes under this run's answer (flow-plan.md, K4); only conversations take one. */
  offerChoices?: (options: NextOption[], question?: string) => void;
  /** The situation's next steps, read in this run: the choice when the agent offers none. */
  noteSituation?: (steps: NextStep[]) => void;
}

/**
 * ToolPort: what an agent can do in the world. Tools that change something outside the system set
 * `requiresApproval` ("this tool writes"). Whether a call then waits for Ugur is decided by the policy engine from
 * the action's class and the project's autonomy (src/policy/, ADR 0040 P2); an uncatalogued writing tool always waits.
 */
export interface Tool {
  spec: ToolSpec;
  /** The arguments as a schema; every registered tool has one (core/tool.ts, defineTool), test doubles may not. */
  input?: ZodObject;
  /** How much of the result the live transcript shows; the model always gets the whole result. */
  previewChars?: number;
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
  /**
   * Why the call cannot work yet, read from the world (a pull request of a branch that has no commit); null when it
   * can. Only reads. Asked before the policy, so Ugur is never asked to approve a call that could only fail.
   */
  blocked?(args: Record<string, unknown>, context: ToolContext): Promise<string | null>;
}

export class ToolInputError extends Error {}
