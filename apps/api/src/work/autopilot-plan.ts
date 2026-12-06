import type { WaitCode } from "./reason.ts";
import type { NextStep } from "./situation.ts";

/**
 * The autopilot's decision (ADR 0067), pure: from the situation's next steps of one project (K3) and a few facts, the
 * moves it would make, in the order it tries them. The situation already ranks what is due; the autopilot only adds
 * which of those steps the platform may take in Ugur's place, and when it must wait.
 *
 * What it never takes: accepting a ticket (merging follows the autonomy, ADR 0040), the approvals of single tool calls
 * (the policy decides those) and raising the autonomy. Those stay Ugur's.
 *
 * A ticket that waits for Ugur's decision (its flow is `waiting_owner`, or it is blocked without a flow) is his for a
 * grace period. After it the autopilot settles it (platform masterplan, R1, 06.12.2026): one last round with the reason,
 * and when that does not get it through, the ticket goes back to the backlog with the reason, out of its sprint.
 */
export type AutopilotMove =
  | { kind: "answer"; initiativeId: string }
  | { kind: "accept"; initiativeId: string; on: "goal" | "initiative" }
  | { kind: "start_sprint"; sprintId: string }
  | { kind: "start_task"; taskId: string }
  | { kind: "start_goal" }
  | { kind: "next_initiative" }
  | { kind: "settle"; taskId: string };

export interface AutopilotFacts {
  now: number;
  /** Seconds since the oldest open question of each initiative was asked. */
  questionAge: Record<string, number>;
  graceSeconds: number;
  /** Inside Ugur's operating window (ADR 0059, E4): only then does the autopilot start new model work by itself. */
  withinHours: boolean;
  hasGoal: boolean;
  /** Initiatives the autopilot started in this project over the last 24 hours, and its daily cap. */
  initiativesToday: number;
  initiativesPerDay: number;
  /** Tickets that wait for Ugur's decision, with the seconds they have waited; a ticket awaiting acceptance is not here. */
  stuck: Record<string, number>;
  /** How long such a ticket is Ugur's before the autopilot settles it (D2 of the platform masterplan). */
  ownerGraceSeconds: number;
}

/** D2 of the platform masterplan (06.12.2026): two hours for a ticket that waits for Ugur's decision. */
export const OWNER_GRACE_SECONDS = 2 * 3_600;

export interface AutopilotDecision {
  moves: AutopilotMove[];
  /** Why it waits when it has no move, in Ugur's words; the first reason that held something back. */
  waiting: string | null;
  /** That reason as a code (masterplan R3); null when nothing held anything back. */
  why: WaitCode | null;
}

export function decide(steps: readonly NextStep[], facts: AutopilotFacts): AutopilotDecision {
  const moves: AutopilotMove[] = [];
  let waiting: string | null = null;
  let why: WaitCode | null = null;
  const hold = (code: WaitCode, reason: string) => {
    if (waiting !== null) return;
    waiting = reason;
    why = code;
  };
  const settled = new Set<string>();
  /** A ticket that waits for Ugur: settled after the grace period, his until then. False when it does not wait for him. */
  const settle = (taskId: string | undefined, reason?: string): boolean => {
    if (!taskId || !(taskId in facts.stuck)) return false;
    if (settled.has(taskId)) return true;
    settled.add(taskId);
    const age = facts.stuck[taskId] ?? 0;
    if (age >= facts.ownerGraceSeconds) moves.push({ kind: "settle", taskId });
    // The flow's own note, when the situation has it: what Ugur would have to decide (Schritt 0, 06.12.2026).
    else hold("owner", `Ein Ticket wartet noch ${Math.ceil((facts.ownerGraceSeconds - age) / 60)} Min. auf deine Entscheidung, danach entscheidet der Autopilot.${reason ? ` Grund: ${reason}` : ""}`);
    return true;
  };
  for (const step of steps) {
    switch (step.kind) {
      case "answer_questions": {
        if (!step.targetId) break;
        const age = facts.questionAge[step.targetId] ?? 0;
        if (age >= facts.graceSeconds) moves.push({ kind: "answer", initiativeId: step.targetId });
        else hold("owner", `Rückfragen warten noch ${Math.ceil((facts.graceSeconds - age) / 60)} Min. auf Ugur, danach nimmt der Autopilot die Vorschläge.`);
        break;
      }
      case "accept":
        // A ticket waiting for acceptance is a merge: that follows the mode (policy/mode.ts), never the autopilot.
        if (step.targetId && (step.on === "goal" || step.on === "initiative")) moves.push({ kind: "accept", initiativeId: step.targetId, on: step.on });
        else if (!settle(step.targetId, step.stuck)) hold("owner", step.stuck ? `${step.label}: ${step.stuck}` : `${step.label}. ${step.detail ?? "Wartet auf deinen Merge."}`);
        break;
      case "start_sprint":
        if (step.targetId) moves.push({ kind: "start_sprint", sprintId: step.targetId });
        break;
      case "start_task":
        if (step.targetId) moves.push({ kind: "start_task", taskId: step.targetId });
        break;
      case "goal":
        if (facts.withinHours) moves.push({ kind: "start_goal" });
        else hold("hours", "Außerhalb des Betriebsfensters startet der Autopilot keine neue Arbeit.");
        break;
      case "plan":
        // Without a goal there is nothing to plan against; the goal step comes first.
        if (!facts.hasGoal) break;
        if (facts.initiativesToday >= facts.initiativesPerDay) hold("quota", `Heute schon ${facts.initiativesToday} Vorhaben gestartet; das nächste folgt morgen.`);
        else if (!facts.withinHours) hold("hours", "Außerhalb des Betriebsfensters startet der Autopilot keine neue Arbeit.");
        else moves.push({ kind: "next_initiative" });
        break;
      case "approvals":
        hold("owner", "Einzelne Freigaben warten auf dich (Abhängigkeiten, CI oder Release fragen immer).");
        break;
      case "unblock":
        if (!settle(step.targetId)) hold("owner", "Ein blockiertes Ticket braucht dich.");
        break;
      case "autonomy":
        break;
    }
  }
  return { moves, waiting, why };
}

/** The brief of an initiative the autopilot starts when nothing is planned: the next milestone of PRODUCT.md. */
export const NEXT_INITIATIVE_TITLE = "Nächster Meilenstein";
export const NEXT_INITIATIVE_BRIEF = [
  "Der Autopilot startet dieses Vorhaben, weil im Projekt nichts mehr läuft oder geplant ist.",
  "Lies PRODUCT.md und wähle den nächsten Meilenstein, dessen Abnahmekriterien noch offen sind. Prüfe im Repository und in den bisherigen Vorhaben, was davon schon geliefert ist, und plane nichts doppelt.",
  "Plane ihn klein: den ersten Sprint fein mit prüfbaren Tickets, folgende Sprints grob. Benenne das Vorhaben im Plan nach dem Meilenstein.",
  "Ist jeder Meilenstein erfüllt, lege keinen Plan an. Stelle stattdessen mit ask_owner eine Frage, welches Ziel als Nächstes gilt, mit deinem Vorschlag.",
].join("\n\n");

/** How a question is answered when Ugur let the grace period pass: the proposal, else the first option, else a rule. */
export const DEFAULT_ANSWER = "Keine Vorgabe von Ugur: Entscheide selbst nach PRODUCT.md und AGENTS.md, nimm die einfachste tragfähige Lösung und halte die Annahme im Plan fest.";

export function autopilotAnswer(question: { proposal: string | null; options: string[] }): string {
  const proposal = question.proposal?.trim();
  if (proposal) return proposal;
  return question.options[0] ?? DEFAULT_ANSWER;
}

/** In the note of every ticket the autopilot laid aside, and of the tickets that hung on it: the review finds them by it (U10). */
export const ASIDE_MARK = "zurück ins Backlog gelegt";

/** Circuit breakers (ADR 0067): failures and steps per day after which a project's autopilot pauses until Ugur resumes. */
export const FAILURES_PER_DAY = 3;
export const MOVES_PER_DAY = 40;
