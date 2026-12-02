import { readinessOf } from "../../../../lib/seat";
import type { AgentEvent, AgentSummary, Seat } from "../../types";
import { DOING } from "../board/progress";
import type { AgentActivity, AgentLiveState } from "./agentState";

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
  const seat = seats.find((entry) => entry.jobs.some((job) => !isWaiting(job)) && entry.status === "online") ?? seats.find((entry) => entry.kind === "cloud") ?? seats[0];
  return seat?.occupant.id ?? agentId;
}

/**
 * Who does what a conversation says: every agent itself, the developer at the seat the conversation belongs to. The
 * API names the seat in live events; without it the lists of the seats say it, and what no machine is known for
 * happens in the cloud.
 */
export function personOfThread(seats: Seat[], agentId: string, threadId: string | undefined, seatId?: string | null): string {
  if (agentId !== DEVELOPER || !seats.length) return agentId;
  const named = seatId ? seats.find((seat) => seat.id === seatId) : undefined;
  if (named) return named.occupant.id;
  const at = threadId
    ? seats.find((seat) => seat.jobs.some((job) => job.threadId === threadId) || seat.conversations?.includes(threadId) || seat.recent.some((run) => run.threadId === threadId))
    : undefined;
  return (at ?? seats.find((seat) => seat.kind === "cloud"))?.occupant.id ?? personOf(seats, agentId);
}

/** Whom an event comes from; a machine names itself in the events of its job. */
export function speakerOf(seats: Seat[], event: Pick<AgentEvent, "agentId" | "threadId" | "seatId" | "data">): string | null {
  if (!event.agentId) return null;
  const node = event.agentId === DEVELOPER && typeof event.data?.nodeId === "string" ? seats.find((seat) => seat.id === `node:${String(event.data?.nodeId)}`) : undefined;
  return node?.occupant.id ?? personOfThread(seats, event.agentId, event.threadId, event.seatId);
}

/** A job that waits for an approval keeps its place, but nobody works on it. */
export const isWaiting = (job: Seat["jobs"][number]) => job.status === "waiting_approval";

/** What a machine does in its job, in a word; null while it has none. */
export function doingAt(seat: Seat): string | null {
  const job = seat.jobs.find((entry) => !isWaiting(entry)) ?? seat.jobs[0];
  if (!job) return null;
  if (isWaiting(job)) return "wartet auf deine Freigabe";
  const phase = PHASES.find((entry) => entry === job.phase);
  return phase ? DOING[phase] : "arbeitet";
}

const FREE: AgentLiveState = { activity: "idle", since: 0, bubble: "" };

/** What the developer does in one conversation, as its live events say; only what happened while the office is open. */
export interface ThreadActivity {
  person: string;
  activity: AgentActivity;
  since: number;
}

/**
 * What everybody does. A seat works while a job runs there and waits while its job waits for an approval. What else
 * the developer does (a conversation, a question, an error) shows at the seat of that conversation; without live
 * events it is the cloud's.
 */
export function statesOf(states: Record<string, AgentLiveState>, seats: Seat[], threads: readonly ThreadActivity[] = []): Record<string, AgentLiveState> {
  const developer = states[DEVELOPER];
  if (!seats.length || !developer) return states;
  const busy = seats.filter((seat) => seat.jobs.some((job) => !isWaiting(job)));
  const next = { ...states };
  delete next[DEVELOPER];
  for (const seat of seats) {
    const running = seat.jobs.find((job) => !isWaiting(job));
    const talking = threads.find((thread) => thread.person === seat.occupant.id && thread.activity === "working");
    const other = threads.find((thread) => thread.person === seat.occupant.id && thread.activity !== "idle");
    if (running) {
      const own = busy.length === 1 && developer.activity !== "idle";
      next[seat.occupant.id] = own ? developer : { activity: "working", since: running.startedAt * 1000, bubble: "" };
    } else if (talking) next[seat.occupant.id] = { activity: "working", since: talking.since, bubble: "" };
    else if (seat.jobs[0]) next[seat.occupant.id] = { activity: "waiting", since: seat.jobs[0].startedAt * 1000, bubble: "" };
    else if (other) next[seat.occupant.id] = { activity: other.activity, since: other.since, bubble: "" };
    else next[seat.occupant.id] = seat.kind === "cloud" && !busy.length && !threads.length ? developer : FREE;
  }
  return next;
}

/** Whoever asked for an approval waits for it, also after the run that asked has ended. */
export function withApprovals(states: Record<string, AgentLiveState>, waiting: readonly string[]): Record<string, AgentLiveState> {
  const asking = waiting.filter((id) => states[id]?.activity === "idle");
  if (!asking.length) return states;
  return { ...states, ...Object.fromEntries(asking.map((id) => [id, { ...(states[id] ?? FREE), activity: "waiting" as const }])) };
}

/** Seats nobody sits at right now. */
export function absentFrom(seats: Seat[]): string[] {
  return seats.filter((seat) => seat.status === "offline").map((seat) => seat.occupant.id);
}

/** What stands on a desk: the machine behind the seat, as far as its system tells. */
export type DeskDeviceKind = "laptop" | "desktop" | "server" | "cloud";

/** A Mac as a laptop, Windows with a screen, Linux (a VPS, say) as a server, the cloud seat as the cloud. */
export function deskDeviceOf(seat: Pick<Seat, "kind" | "device">): DeskDeviceKind {
  if (seat.kind === "cloud") return "cloud";
  const platform = seat.device?.platform;
  if (platform === "linux") return "server";
  if (platform === "win32") return "desktop";
  return "laptop";
}

/** What the sign on a desk says. */
export interface DeskSign {
  seatId: string;
  title: string;
  text: string;
  online: boolean;
  working: boolean;
  device: DeskDeviceKind;
}

export function signsOf(seats: Seat[], projectName: (id: string) => string): Record<string, DeskSign> {
  return Object.fromEntries(
    seats.map((seat) => {
      const online = seat.status === "online";
      const job = seat.jobs.find((entry) => !isWaiting(entry)) ?? seat.jobs[0];
      // Connected is not ready: a desk whose machine lacks Docker or a signed-in CLI does not say "frei".
      const text = !online ? "offline" : job ? (isWaiting(job) ? "wartet auf dich" : job.projectId ? projectName(job.projectId) : "im Auftrag") : seat.answering ? "im Gespräch" : readinessOf(seat).state === "blocked" ? "nicht bereit" : "frei";
      return [seat.occupant.id, { seatId: seat.id, title: seat.name, text, online, working: online && job !== undefined && !isWaiting(job), device: deskDeviceOf(seat) }];
    }),
  );
}
