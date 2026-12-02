import { DELIVERY, type StepDefinition } from "./delivery.ts";
import { ONBOARDING } from "./onboarding.ts";
import { PLANNING } from "./planning.ts";
import { REVIEW } from "./review.ts";

/** The workflows the engine knows (ADR 0040 P3, ADR 0041, ADR 0059): their steps in order. */
export const FLOWS = { delivery: DELIVERY, planning: PLANNING, onboarding: ONBOARDING, review: REVIEW } as const satisfies Record<string, StepDefinition[]>;
export type WorkflowKind = keyof typeof FLOWS;

/** Flows whose steps write artifacts for the owner to read and approve, not code: planning, the goal, the review. */
export function writesArtifacts(kind: string): boolean {
  return kind === "planning" || kind === "onboarding" || kind === "review";
}

export function flowOf(kind: string): StepDefinition[] {
  const flow = FLOWS[kind as WorkflowKind];
  if (!flow) throw new Error(`Unbekannter Ablauf "${kind}".`);
  return flow;
}

export function stepDefinition(kind: string, step: string): StepDefinition {
  const definition = flowOf(kind).find((entry) => entry.id === step);
  if (!definition) throw new Error(`Unbekannter Schritt "${step}" im Ablauf "${kind}".`);
  return definition;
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
  return FLOWS[kind as WorkflowKind]?.find((entry) => entry.id === step)?.label ?? RETIRED_LABELS[step] ?? step;
}

export function nextStep(kind: string, step: string): string | undefined {
  const flow = flowOf(kind);
  return flow[flow.findIndex((entry) => entry.id === step) + 1]?.id;
}
