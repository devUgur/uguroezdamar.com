import type { OfficeInitiative } from "../../types";

/** Labels of the planning steps (apps/api/src/workflow/planning.ts). */
export const PLANNING_STEPS = [
  { step: "intake", label: "Eingang" },
  { step: "design", label: "Entwurf" },
  { step: "plan", label: "Planung" },
];

/** The kinds of projects whose initiatives are designed before the plan (profiles/catalog.ts `design`, O4). */
export const DESIGN_PROFILES: readonly string[] = ["web-app", "mobile-app", "game", "website"];

/** The planning holds at the design until Ugur approves it or asks for changes. */
export function waitsForDesign(initiative: OfficeInitiative): boolean {
  return initiative.planning?.status === "awaiting_acceptance" && initiative.planning.step === "design";
}

/** The review after a sprint (apps/api/src/workflow/review.ts, ADR 0059, Z4). */
export const REVIEW_STEPS = [{ step: "review", label: "Rückblick" }];

/** An approved plan: its sprint may wait while another sprint of the project runs (one at a time). */
function approvedText(sprint: OfficeInitiative["sprint"]): string {
  if (sprint === "planned") return "freigegeben, wartet auf den laufenden Sprint";
  if (sprint === "done") return "freigegeben, alle Sprints fertig";
  return "freigegeben, Sprint läuft";
}

/** Where a planning stands, in Ugur's words. */
export function phaseOf(initiative: OfficeInitiative): { text: string; needsOwner: boolean } {
  const planning = initiative.planning;
  if (!planning) return { text: "geplant", needsOwner: false };
  const review = initiative.review;
  if (planning.status === "done" && review && review.status !== "done" && review.status !== "cancelled") {
    if (review.status === "awaiting_acceptance" || review.status === "waiting_owner") return { text: "Rückblick wartet auf dich", needsOwner: true };
    return { text: "Team prüft den Sprint", needsOwner: false };
  }
  const openQuestions = initiative.questions.filter((question) => !question.answer).length;
  if (planning.status === "waiting_owner") return { text: openQuestions === 1 ? "1 Rückfrage an dich" : openQuestions ? `${openQuestions} Rückfragen an dich` : "wartet auf dich", needsOwner: true };
  if (waitsForDesign(initiative)) return { text: "Entwurf zur Freigabe", needsOwner: true };
  if (planning.status === "awaiting_acceptance") return { text: "Planung zur Freigabe", needsOwner: true };
  if (planning.status === "done") return { text: approvedText(initiative.sprint), needsOwner: false };
  if (planning.status === "cancelled") return { text: "abgebrochen", needsOwner: false };
  return { text: `Team plant: ${PLANNING_STEPS.find((step) => step.step === planning.step)?.label ?? planning.step}`, needsOwner: false };
}
