import type { AgentEvent } from "../../types";

/** One move of a project's autopilot (apps/api/src/work/autopilot.ts): what it did by itself, or why it failed. */
export interface AutopilotMove {
  id: number;
  at: number;
  projectId: string | null;
  move: string;
  outcome: "done" | "failed";
  detail: string;
}

/** Names of the moves in the owner's words; an unknown one stands as it is. */
const MOVES: Record<string, string> = {
  answer: "Frage beantwortet",
  accept: "Vorschlag angenommen",
  approve_goal: "Ziel freigegeben",
  approve_plan: "Plan freigegeben",
  approve_design: "Entwurf freigegeben",
  approve_review: "Prüfung angenommen",
  start_sprint: "Sprint gestartet",
  start_task: "Ticket gestartet",
  start_goal: "Ziel begonnen",
  next_initiative: "Nächstes Vorhaben",
  settle: "Wartendes Ticket entschieden",
  last_round: "Letzte Runde",
  lay_aside: "Ins Backlog zurückgelegt",
  retry: "Erneut versucht",
  escalate: "An den Planer gegeben",
  skip_review: "Prüfung übersprungen",
  revise_goal: "Ziel überarbeitet",
  mode: "Modus geändert",
  pause: "Pausiert",
};

export const moveLabel = (move: string): string => MOVES[move] ?? move;

const str = (value: unknown): string => (typeof value === "string" ? value : "");

/** The autopilot's moves among the history's events, the newest first. */
export function autopilotMoves(events: readonly AgentEvent[]): AutopilotMove[] {
  return events
    .filter((event) => event.type === "autopilot")
    .map((event) => ({
      id: event.id,
      at: event.ts,
      projectId: event.projectId || null,
      move: str(event.data?.move),
      outcome: event.data?.outcome === "failed" ? ("failed" as const) : ("done" as const),
      detail: str(event.data?.detail),
    }))
    .reverse();
}
