import { cn } from "@ugur/core";
import type { OfficePlan, PlanTicket } from "../../types";
import { STATUS_LABEL } from "../board/board";
import { placeDependencies, sprintSummary, type PlacedDependency } from "./plan";

interface InitiativePlanProps {
  plan: OfficePlan;
  /** Before the approval every ticket is a draft in the backlog; its status says nothing yet. */
  approved: boolean;
}

const SPRINT_STATE: Record<string, string> = { planned: "geplant", active: "läuft", done: "fertig" };

function dependencyText(dependency: PlacedDependency): string {
  if (dependency.place === "same") return `${dependency.title} (gleicher Sprint)`;
  if (dependency.place === "outside") return `${dependency.title} (außerhalb der Sprints)`;
  return `${dependency.title} (${dependency.sprint})`;
}

function Ticket({ ticket, epic, dependencies, approved }: { ticket: PlanTicket; epic: string | null; dependencies: PlacedDependency[]; approved: boolean }) {
  const meta = [epic, ticket.role, ticket.storyPoints ? `${ticket.storyPoints} Punkte` : "", approved ? STATUS_LABEL[ticket.status] : ""].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-col gap-1 border-t border-border px-3 py-2 first:border-t-0">
      <p className="text-sm font-medium">{ticket.title}</p>
      {meta ? <p className="text-xs text-muted-foreground">{meta}</p> : null}
      {ticket.acceptanceCriteria.length ? (
        <ul aria-label="Abnahmekriterien" className="list-disc pl-4 text-xs leading-relaxed">
          {ticket.acceptanceCriteria.map((criterion) => (
            <li key={criterion}>{criterion}</li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-destructive">Ohne Abnahmekriterien</p>
      )}
      {dependencies.length ? (
        <p className={cn("text-xs text-muted-foreground", dependencies.some((dependency) => dependency.place === "later") && "text-destructive")}>
          Braucht: {dependencies.map(dependencyText).join(", ")}
        </p>
      ) : null}
    </li>
  );
}

/** The plan as Ugur reads it: every sprint with its goal and its tickets, their criteria and what they wait for. */
export function InitiativePlan({ plan, approved }: InitiativePlanProps) {
  const epics = new Map(plan.epics.map((epic) => [epic.id, epic.title]));
  const tickets = plan.sprints.reduce((sum, sprint) => sum + sprint.tickets.length, 0) + plan.unplanned.length;
  if (!tickets) return null;
  return (
    <section aria-label="Plan" className="flex flex-col gap-3">
      <h3 className="flex items-baseline justify-between font-sans text-sm font-medium">
        <span>Plan</span>
        <span className="text-xs font-normal text-muted-foreground">
          {plan.sprints.length === 1 ? "1 Sprint" : `${plan.sprints.length} Sprints`} · {tickets === 1 ? "1 Ticket" : `${tickets} Tickets`}
        </span>
      </h3>
      {plan.sprints.map((sprint, index) => (
        <article key={sprint.id} className="rounded-lg border border-border bg-card">
          <header className="flex flex-col gap-1 border-b border-border p-3">
            <p className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {index + 1}. {sprint.name}
              </span>
              <span>{SPRINT_STATE[sprint.status] ?? sprint.status}</span>
            </p>
            <p className="text-sm">{sprint.goal ?? "Ohne Ziel"}</p>
            <p className="text-xs text-muted-foreground">{sprintSummary(sprint)}</p>
          </header>
          <ol>
            {sprint.tickets.map((ticket) => (
              <Ticket key={ticket.id} ticket={ticket} epic={ticket.epicId ? (epics.get(ticket.epicId) ?? null) : null} dependencies={placeDependencies(plan, index, ticket)} approved={approved} />
            ))}
          </ol>
        </article>
      ))}
      {plan.unplanned.length ? (
        <article className="rounded-lg border border-dashed border-border">
          <header className="border-b border-border p-3 text-xs text-muted-foreground">In keinem Sprint: bleibt im Backlog, bis es jemand einplant</header>
          <ol>
            {plan.unplanned.map((ticket) => (
              <Ticket key={ticket.id} ticket={ticket} epic={ticket.epicId ? (epics.get(ticket.epicId) ?? null) : null} dependencies={placeDependencies(plan, -1, ticket)} approved={approved} />
            ))}
          </ol>
        </article>
      ) : null}
    </section>
  );
}
