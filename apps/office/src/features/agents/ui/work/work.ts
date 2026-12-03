import type { OfficeInitiative, OfficeScope } from "../../types";

/**
 * "Go to work": Ugur sends the team into a project without a wish of his own. It is an initiative like any other
 * (ADR 0041), only its brief is written here: look at the project, find what moves it on, ask where a decision is
 * his, and plan the next step. Everything after that is the planning that exists: questions, plan, approval, sprint.
 */
export const WORK_TITLE = "Nächste Schritte";

/** The longest hint Ugur gives along; the brief of an initiative holds far more. */
export const FOCUS_CHARS = 2_000;

export function workOrder(projectName: string, focus = ""): { title: string; brief: string } {
  const hint = focus.trim().slice(0, FOCUS_CHARS);
  const brief = [
    "Ugur schickt das Team in dieses Projekt an die Arbeit, ohne einen eigenen Wunsch vorzugeben.",
    "Seht euch das Projekt an: das Ziel (PRODUCT.md), offene Tickets und Issues, den Stand des Codes, Tests und CI.",
    "Findet heraus, was das Projekt jetzt am meisten voranbringt, und plant daraus den nächsten sinnvollen Schritt als ein überschaubares Vorhaben: ein Sprint mit wenigen Tickets, dessen Ergebnis Ugur prüfen kann.",
    "Wo eine Entscheidung bei Ugur liegt, stellt Rückfragen, jede mit einem Vorschlag, statt zu raten. Plant nichts doppelt, was schon als Ticket existiert.",
    hint ? `Ugurs Hinweis dazu: ${hint}` : "",
  ];
  return { title: `${WORK_TITLE}: ${projectName}`.slice(0, 200), brief: brief.filter(Boolean).join("\n\n") };
}

const OPEN = new Set(["running", "waiting_owner", "awaiting_acceptance"]);

/** The projects whose team already plans or waits for Ugur: a second order would only plan the same twice. */
export function planningProjects(initiatives: readonly OfficeInitiative[]): Set<string> {
  return new Set(initiatives.filter((initiative) => initiative.planning && OPEN.has(initiative.planning.status)).map((initiative) => initiative.projectId));
}

/** Something the team asks Ugur, with the initiative it belongs to. */
export interface OwnerQuestion {
  id: string;
  initiativeId: string;
  projectId: string;
  /** The initiative's title: what the question is about. */
  about: string;
  question: string;
  why: string | null;
  proposal: string | null;
  /** The answers to click; empty for a free question. */
  options: string[];
  /** The agent who asked. */
  askedBy: string | null;
}

/** What waits for an answer in the scope, the oldest initiative first, every question in the order it was asked. */
export function openQuestions(initiatives: readonly OfficeInitiative[], scope: OfficeScope, answered: ReadonlySet<string> = new Set()): OwnerQuestion[] {
  return [...initiatives]
    .filter((initiative) => (scope === null || initiative.projectId === scope) && initiative.planning?.status === "waiting_owner")
    .sort((a, b) => a.createdAt - b.createdAt)
    .flatMap((initiative) =>
      initiative.questions
        .filter((question) => !question.answer && !answered.has(question.id))
        .map(({ id, question, why, proposal, options, askedBy }) => ({ id, initiativeId: initiative.id, projectId: initiative.projectId, about: initiative.title, question, why, proposal, options: options ?? [], askedBy })),
    );
}
