import type { OfficeScope, Thread } from "../../types";

interface Whose {
  agentId: string;
  /** The office's scope: null is the company level, which sees the conversations of every project. */
  scope: OfficeScope;
  /** The machine whose developer one looks at; null: the cloud, and every other agent. */
  seatId: string | null;
}

/**
 * Every open conversation of one agent that the inspector shows, newest first: all of them, not only those one began,
 * because what the office shows the agent doing (its bubbles) may happen in any of them. A ticket's conversation
 * belongs to no machine, so a seat shows only what was said with it.
 */
export function agentThreads(threads: readonly Thread[], { agentId, scope, seatId }: Whose): Thread[] {
  return threads
    .filter((thread) => thread.agentId === agentId && (scope === null || thread.projectId === scope))
    .filter((thread) => (thread.taskId ? seatId === null : (thread.seatId ?? null) === seatId))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** The one to show: the one picked while it is still open, otherwise the newest, where the agent was last at work. */
export function shownThread(threads: readonly Thread[], picked: string | null): Thread | null {
  return threads.find((thread) => thread.id === picked) ?? threads[0] ?? null;
}

export interface ThreadGroup {
  /** The project; null the company level. */
  projectId: string | null;
  threads: Thread[];
}

/** On the company level by project, the project with the latest conversation first; in a project one group. */
export function groupThreads(threads: readonly Thread[]): ThreadGroup[] {
  const groups = new Map<string | null, Thread[]>();
  for (const thread of threads) {
    const group = groups.get(thread.projectId);
    if (group) group.push(thread);
    else groups.set(thread.projectId, [thread]);
  }
  return [...groups].map(([projectId, list]) => ({ projectId, threads: list }));
}

const TIME_ZONE = "Europe/Berlin";

/** When a conversation last moved, as short as the list allows: minutes, the time of today, otherwise the day. */
export function whenText(updatedAt: number, nowMs: number): string {
  const minutes = Math.max(0, Math.round((nowMs / 1000 - updatedAt) / 60));
  if (minutes < 1) return "gerade eben";
  if (minutes < 60) return `vor ${minutes} Min.`;
  const day = (ms: number) => new Date(ms).toLocaleDateString("de-DE", { timeZone: TIME_ZONE });
  const at = updatedAt * 1000;
  return day(at) === day(nowMs)
    ? new Date(at).toLocaleTimeString("de-DE", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" })
    : new Date(at).toLocaleDateString("de-DE", { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit" });
}
