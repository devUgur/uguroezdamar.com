import type { OfficeInitiative } from "../../types";

/** Labels of the planning steps (apps/api/src/workflow/planning.ts). */
export const PLANNING_STEPS = [
  { step: "intake", label: "Eingang" },
  { step: "plan", label: "Planung" },
];

/** Where a planning stands, in Ugur's words. */
export function phaseOf(initiative: OfficeInitiative): { text: string; needsOwner: boolean } {
  const planning = initiative.planning;
  if (!planning) return { text: "geplant", needsOwner: false };
  const openQuestions = initiative.questions.filter((question) => !question.answer).length;
  if (planning.status === "waiting_owner") return { text: openQuestions === 1 ? "1 Rückfrage an dich" : openQuestions ? `${openQuestions} Rückfragen an dich` : "wartet auf dich", needsOwner: true };
  if (planning.status === "awaiting_acceptance") return { text: "Planung zur Freigabe", needsOwner: true };
  if (planning.status === "done") return { text: "freigegeben, Sprint läuft", needsOwner: false };
  if (planning.status === "cancelled") return { text: "abgebrochen", needsOwner: false };
  return { text: `Team plant: ${PLANNING_STEPS.find((step) => step.step === planning.step)?.label ?? planning.step}`, needsOwner: false };
}
