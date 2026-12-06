import type { OfficeInitiative, OfficePlan, PlanSprint, PlanTicket } from "../../types";

/** Changes whenever the plan on the server may have changed: a new pass, a new state, another number of tickets. */
export function planKey(initiative: OfficeInitiative): string {
  const { planning, review, backlog } = initiative;
  return [initiative.id, planning?.status ?? "", planning?.steps.length ?? 0, review?.id ?? "", review?.status ?? "", backlog.epic ?? 0, backlog.story ?? 0, backlog.task ?? 0].join(":");
}

/** Where a ticket's dependency lies, seen from the sprint of the ticket. */
export type DependencyPlace = "same" | "earlier" | "later" | "outside";

export interface PlacedDependency {
  id: string;
  title: string;
  place: DependencyPlace;
  /** The name of the sprint it lies in; null outside the plan's sprints. */
  sprint: string | null;
}

/**
 * Every dependency of a ticket with the sprint it lies in. "later" must not happen (sprint_propose refuses it); the
 * view marks it. A ticket in no sprint (`sprintIndex` below zero) comes after all of them.
 */
export function placeDependencies(plan: OfficePlan, sprintIndex: number, ticket: PlanTicket): PlacedDependency[] {
  const own = sprintIndex < 0 ? plan.sprints.length : sprintIndex;
  return ticket.dependsOn.map((dependency) => {
    const index = plan.sprints.findIndex((sprint) => sprint.tickets.some((entry) => entry.id === dependency.id));
    const place: DependencyPlace = index < 0 ? "outside" : index === own ? "same" : index < own ? "earlier" : "later";
    return { ...dependency, place, sprint: index < 0 ? null : (plan.sprints[index]?.name ?? null) };
  });
}

/** Tickets that wait for nothing else in their sprint: these can run side by side, as far as the limits allow. */
export function startsTogether(sprint: PlanSprint): PlanTicket[] {
  const inSprint = new Set(sprint.tickets.map((ticket) => ticket.id));
  return sprint.tickets.filter((ticket) => !ticket.dependsOn.some((dependency) => inSprint.has(dependency.id)));
}

/** Tickets and story points of a sprint in a few words. */
export function sprintSummary(sprint: PlanSprint): string {
  const points = sprint.tickets.reduce((sum, ticket) => sum + (ticket.storyPoints ?? 0), 0);
  const together = startsTogether(sprint).length;
  return [
    sprint.tickets.length === 1 ? "1 Ticket" : `${sprint.tickets.length} Tickets`,
    points ? `${points} Punkte` : "",
    sprint.tickets.length > 1 ? (together > 1 ? `${together} können nebeneinander starten` : "läuft nacheinander") : "",
  ].filter(Boolean).join(" · ");
}
