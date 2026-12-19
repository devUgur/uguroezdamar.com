import { chatHref } from "@/src/lib/place";
import type { NextKind, NextOption } from "../../types";

/**
 * What a click on an option does (flow-plan K4), decided in one place so that the card says it before the click and
 * the click does exactly that: the platform starts it, the office opens the place where Ugur decides, or the option is
 * sent to the agent as Ugur's answer.
 */
export type Effect = { kind: "run"; text: string } | { kind: "open"; text: string } | { kind: "say"; text: string };

/** Started by the platform at once: nothing is left to decide. */
export const RUNS: readonly NextKind[] = ["start_task", "start_sprint", "goal", "retry", "cancel", "team", "approve_plan"];

const OPENS: Record<Exclude<NextKind, (typeof RUNS)[number]>, string> = {
  answer_questions: "öffnet die Rückfragen",
  accept: "öffnet die Abnahme",
  approvals: "öffnet die Freigaben",
  unblock: "öffnet das Ticket",
  autonomy: "öffnet die Autonomie",
  plan: "öffnet „Neues Vorhaben“",
  conversation: "öffnet das Gespräch",
};

export function effectOf(option: NextOption, recipient: string): Effect {
  const kind = option.action?.kind;
  if (!kind) return { kind: "say", text: `als Antwort an ${recipient}` };
  if (RUNS.includes(kind)) return { kind: "run", text: "startet sofort" };
  // Without a place in the office the option is said, and the card says so: it never promises what it cannot do.
  if (option.action && !placeOf(option.action)) return { kind: "say", text: `als Antwort an ${recipient}` };
  return { kind: "open", text: OPENS[kind as keyof typeof OPENS] };
}

const ID = /^[A-Za-z0-9-]{1,60}$/;

/** Where in the office Ugur decides an "open" option; null where there is no such place, then it is said instead. */
export function placeOf(action: NonNullable<NextOption["action"]>): string | null {
  const projectId = encodeURIComponent(action.projectId);
  const office = (select: string) => `/?project=${projectId}&select=${select}`;
  const target = action.targetId && ID.test(action.targetId) ? action.targetId : null;
  // Where a ticket, an initiative or a goal is decided; goals live on the project's page, not in the inspector.
  const at = (on: NonNullable<typeof action.on>) =>
    !target ? null : on === "goal" ? `/settings/projects/${projectId}` : on === "ticket" ? `/?project=${projectId}&view=board&select=task:${target}` : on === "initiative" ? office(`initiative:${target}`) : null;
  switch (action.kind) {
    case "answer_questions":
      return at(action.on ?? "initiative");
    case "accept":
      // Older choices do not say what they accept; without it the place would be a guess.
      return action.on ? at(action.on) : null;
    case "unblock":
      return at("ticket");
    case "approvals":
      return office("approvals");
    case "autonomy":
      // The mode is picked on the project's page (structure plan S1).
      return `/settings/projects/${projectId}`;
    case "plan":
      return office("initiative:new");
    case "conversation":
      return target ? chatHref(target, action.projectId || null) : null;
    default:
      return null;
  }
}
