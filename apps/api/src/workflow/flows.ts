import { FLOW_FILES, type FlowFile, type FlowStepFile } from "../definitions.generated.ts";

/**
 * The workflows the engine knows (ADR 0040 P3, ADR 0041, ADR 0059), read from `apps/api/definitions/flows/` (orchestration
 * plan O1, 03.12.2026). A flow is a list of building blocks; the engine acts on what a block says about itself (what it
 * produces, what it reads, how the flow ends), never on its name, so a new flow or step is a file, not engine code.
 */
export interface StepDefinition {
  id: string;
  agentId: string;
  label: string;
  /** What the role does in this step; the engine adds the task, earlier handoffs and the handoff rule. */
  instruction: string;
  /** Every pass of this step writes the plan anew: what an earlier pass drafted is thrown away first (work/plan.ts). */
  redrafts?: boolean;
  /**
   * What the step hands on, and with it what happens after it:
   * - code: a pull request that must have a green run before the flow goes on; it runs on a machine when one is free;
   * - verdict: an independent review of that code, which can send the work back to the code step;
   * - report: what was found on a ticket that changes nothing; the platform files its tickets (workflow/report.ts);
   * - notes, plan, goal, patch: an artifact Ugur reads; open questions to him hold the flow.
   */
  produces: FlowStepFile["produces"];
  /** Which part of the project's profile the role is told (profiles/catalog.ts). */
  brief: FlowStepFile["brief"];
  /** What the step reads besides the task. */
  reads: FlowStepFile["reads"];
  /** "owner": the flow holds after this step until Ugur approves its result or asks for changes (O4). */
  gate?: NonNullable<FlowStepFile["gate"]>;
  /** "design": the step runs only for an initiative with a user interface (O4). */
  when?: NonNullable<FlowStepFile["when"]>;
}

export interface FlowDefinition {
  kind: string;
  label: string;
  /** A ticket goes through the team; an initiative is planned, its goal or its review written. */
  on: FlowFile["on"];
  /** How the flow starts by itself (work/flow-starts.ts); null: a person or the autopilot starts it. */
  start: FlowFile["start"];
  /** What becomes of a report's findings; null for a flow without one. */
  report: FlowFile["report"];
  /** The first line of an initiative step's prompt, before the initiative's id and title. */
  subject: string | null;
  /** After the last step: Ugur accepts, autonomy may merge first, or an empty patch lets the plan go on. */
  finish: FlowFile["finish"];
  /** What Ugur changes when he sends the result back ("am Plan", "am Entwurf"). */
  draft: string | null;
  /** Added to the heading of his change requests in the prompt. */
  changes: string | null;
  /** What the redrafting step is told when Ugur sends the result back. */
  revision: string | null;
  /** A small job: at most this many changed files and no protected ones, otherwise it waits for Ugur (O2). */
  maxFiles: number | null;
  steps: StepDefinition[];
}

const toStep = (step: FlowStepFile): StepDefinition => ({
  id: step.id,
  agentId: step.role,
  label: step.label,
  instruction: step.instruction,
  ...(step.redrafts ? { redrafts: true } : {}),
  produces: step.produces,
  brief: step.brief,
  reads: step.reads,
  ...(step.gate ? { gate: step.gate } : {}),
  ...(step.when ? { when: step.when } : {}),
});

export const FLOW_DEFINITIONS: Readonly<Record<string, FlowDefinition>> = Object.fromEntries(
  FLOW_FILES.map((flow) => [
    flow.id,
    { kind: flow.id, label: flow.label, on: flow.on, start: flow.start, report: flow.report, subject: flow.subject, finish: flow.finish, draft: flow.draft, changes: flow.changes, revision: flow.revision, maxFiles: flow.maxFiles, steps: flow.steps.map(toStep) },
  ]),
);

/** The steps of each flow in order. */
export const FLOWS: Readonly<Record<string, StepDefinition[]>> = Object.fromEntries(Object.values(FLOW_DEFINITIONS).map((flow) => [flow.kind, flow.steps]));
export type WorkflowKind = string;

export function flowDefinition(kind: string): FlowDefinition {
  const flow = FLOW_DEFINITIONS[kind];
  if (!flow) throw new Error(`Unbekannter Ablauf "${kind}".`);
  return flow;
}

/** Flows whose steps write artifacts for the owner to read and approve, not code: planning, the goal, the review. */
export function writesArtifacts(kind: string): boolean {
  return FLOW_DEFINITIONS[kind]?.on === "initiative";
}

/** Flows that carry one ticket: its status follows the flow, and its sprint goes on when the flow waits or ends. */
export function onTicket(kind: string): boolean {
  return FLOW_DEFINITIONS[kind]?.on === "ticket";
}

/** The flows on a ticket (team delivery, quick job, reports), in the order of the chain. */
export const TICKET_FLOWS: readonly string[] = Object.values(FLOW_DEFINITIONS).filter((flow) => flow.on === "ticket").map((flow) => flow.kind);

/**
 * The same as an SQL list, for `kind IN (…)`. Built from the compiled definitions, whose names the compiler allows only
 * as folder names of lowercase letters and dashes; nothing a caller sends ends up here.
 */
const asSql = (kinds: readonly string[]) => `(${kinds.map((kind) => `'${kind.replace(/[^a-z-]/g, "")}'`).join(", ")})`;
export const TICKET_FLOWS_SQL = asSql(TICKET_FLOWS);

/** The ticket flows that change the repository. Only they take a place of the team; a report reads (E18). */
export const DELIVERY_FLOWS: readonly string[] = TICKET_FLOWS.filter((kind) => FLOW_DEFINITIONS[kind]?.finish !== "report");
export const DELIVERY_FLOWS_SQL = asSql(DELIVERY_FLOWS);

export function flowOf(kind: string): StepDefinition[] {
  return flowDefinition(kind).steps;
}

/**
 * The roles that build a ticket (orchestration plan O3, decided 03.12.2026): the code step goes to the ticket's role
 * when it is one of them, otherwise to the step's role. The designer joins with O4; the reviewer stays for all.
 */
export const BUILDERS = ["developer", "devops"] as const;

/** Who does this step of this ticket: the ticket's role for a code step, the step's role for every other. */
export function stepAgent(definition: Pick<StepDefinition, "agentId" | "produces">, ticketRole: string | null | undefined): string {
  return definition.produces === "code" && ticketRole && (BUILDERS as readonly string[]).includes(ticketRole) ? ticketRole : definition.agentId;
}

export function stepDefinition(kind: string, step: string): StepDefinition {
  const definition = flowOf(kind).find((entry) => entry.id === step);
  if (!definition) throw new Error(`Unbekannter Schritt "${step}" im Ablauf "${kind}".`);
  return definition;
}

/** A step of a flow, or undefined for steps of earlier versions that old runs still name. */
export function findStep(kind: string, step: string): StepDefinition | undefined {
  return FLOW_DEFINITIONS[kind]?.steps.find((entry) => entry.id === step);
}

/** What a step produces; null for steps no flow has any more. */
export function producedBy(kind: string, step: string): StepDefinition["produces"] | null {
  return findStep(kind, step)?.produces ?? null;
}

/** The step of a flow that writes the code, where a verdict sends work back to; null in flows without code. */
export function codeStep(kind: string): string | null {
  return FLOW_DEFINITIONS[kind]?.steps.find((entry) => entry.produces === "code")?.id ?? null;
}

/** The step of a flow that judges the code; null in flows without one. */
export function verdictStep(kind: string): string | null {
  return FLOW_DEFINITIONS[kind]?.steps.find((entry) => entry.produces === "verdict")?.id ?? null;
}

/** Steps of earlier versions of the flows: their runs stay in the history and still need a name. */
const RETIRED_LABELS: Record<string, string> = {
  intake: "Eingang",
  requirements: "Anforderungen",
  plan: "Plan",
  architecture: "Architektur",
  review: "Konzeptprüfung",
  backlog: "Backlog",
  sprint: "Sprintplanung",
  summary: "Zusammenfassung",
  report: "Bericht",
};

/** The name of a step for people. Unlike stepDefinition it never throws: old runs contain steps no flow has any more. */
export function stepLabel(kind: string, step: string): string {
  return findStep(kind, step)?.label ?? RETIRED_LABELS[step] ?? step;
}

export function nextStep(kind: string, step: string): string | undefined {
  const flow = flowOf(kind);
  return flow[flow.findIndex((entry) => entry.id === step) + 1]?.id;
}
