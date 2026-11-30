import type { AgentSummary, Seat } from "../../types";
import { DOING } from "../board/progress";
import type { AgentLiveState } from "./agentState";

/** The agent whose work the seats do: every seat has a developer of its own in the world. */
export const DEVELOPER = "developer";
const PHASES = ["source", "coding", "verify"] as const;

/** Who is seen in the office: the team, with one developer per seat instead of the one agent behind them. */
export function peopleOf(agents: AgentSummary[], seats: Seat[]): AgentSummary[] {
  if (!seats.length) return agents;
  return agents.flatMap((agent) =>
    agent.id === DEVELOPER ? seats.map((seat, index) => ({ ...agent, id: seat.occupant.id, name: `${agent.name} · ${seat.name}`, desk: { x: agent.desk.x + index / 100, y: agent.desk.y } })) : [agent],
  );
}

export function seatOf(seats: Seat[], personId: string | null): Seat | null {
  return seats.find((seat) => seat.occupant.id === personId) ?? null;
}

/** The one agent behind a person of the office: a developer at a seat is the developer. */
export function agentIdOf(seats: Seat[], personId: string): string {
  return seatOf(seats, personId) ? DEVELOPER : personId;
}

/** The developer who takes part when something happens to "the developer": who works, otherwise the cloud's. */
export function personOf(seats: Seat[], agentId: string): string {
  if (agentId !== DEVELOPER || !seats.length) return agentId;
  const seat = seats.find((entry) => entry.jobs.length > 0 && entry.status === "online") ?? seats.find((entry) => entry.kind === "cloud") ?? seats[0];
  return seat?.occupant.id ?? agentId;
}

/** What a machine does in its job, in a word; null while it has none. */
export function doingAt(seat: Seat): string | null {
  const job = seat.jobs[0];
  if (!job) return null;
  const phase = PHASES.find((entry) => entry === job.phase);
  return phase ? DOING[phase] : "arbeitet";
}

const FREE: AgentLiveState = { activity: "idle", since: 0, bubble: "" };

/**
 * What everybody does. A seat works while it has a job. What else the developer does (a conversation, a question, an
 * error) happens in the cloud, or at the one seat that has a job.
 */
export function statesOf(states: Record<string, AgentLiveState>, seats: Seat[]): Record<string, AgentLiveState> {
  const developer = states[DEVELOPER];
  if (!seats.length || !developer) return states;
  const busy = seats.filter((seat) => seat.jobs.length > 0);
  const next = { ...states };
  delete next[DEVELOPER];
  for (const seat of seats) {
    const job = seat.jobs[0];
    if (job) {
      const own = busy.length === 1 && developer.activity !== "idle";
      next[seat.occupant.id] = own ? developer : { activity: "working", since: job.startedAt * 1000, bubble: "" };
    } else next[seat.occupant.id] = seat.kind === "cloud" && !busy.length ? developer : FREE;
  }
  return next;
}

/** Seats nobody sits at right now. */
export function absentFrom(seats: Seat[]): string[] {
  return seats.filter((seat) => seat.status === "offline").map((seat) => seat.occupant.id);
}

/** What the sign on a desk says. */
export interface DeskSign {
  seatId: string;
  title: string;
  text: string;
  online: boolean;
  working: boolean;
}

export function signsOf(seats: Seat[], projectName: (id: string) => string): Record<string, DeskSign> {
  return Object.fromEntries(
    seats.map((seat) => {
      const online = seat.status === "online";
      const project = seat.jobs[0]?.projectId;
      const text = !online ? "offline" : seat.jobs.length ? (project ? projectName(project) : "im Auftrag") : "frei";
      return [seat.occupant.id, { seatId: seat.id, title: seat.name, text, online, working: online && seat.jobs.length > 0 }];
    }),
  );
}
