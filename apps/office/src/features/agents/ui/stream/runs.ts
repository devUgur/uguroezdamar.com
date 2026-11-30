import type { AgentEvent, OfficeTask } from "../../types";
import { activityOf, currentActivity, type AgentActivity } from "../office/agentState";
import { buildTranscript, type TranscriptEntry, type TranscriptTotals } from "../transcript/transcript";

/** One conversation or run in the history: everything that happened in it, in order. */
export interface StreamRun {
  threadId: string;
  agentId: string;
  title: string;
  projectId: string | null;
  activity: AgentActivity;
  lastAt: number;
  entries: TranscriptEntry[];
  totals: TranscriptTotals;
}

/** Events newer than loaded ones, older pages and a reload may overlap: each event once, in order. */
export function mergeEvents(known: AgentEvent[], more: AgentEvent[], most = 2_000): AgentEvent[] {
  const byId = new Map(known.map((event) => [event.id, event]));
  for (const event of more) byId.set(event.id, event);
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-most);
}

/**
 * The history as runs, the newest first. Agents work at the same time, so a run is what one conversation holds; mixing
 * their steps would pair one agent's tool call with another's result.
 */
export function runsOf(events: AgentEvent[], tasks: Pick<OfficeTask, "id" | "title">[], now: number): StreamRun[] {
  const threads = new Map<string, AgentEvent[]>();
  for (const event of events) {
    if (!event.agentId || !event.threadId) continue;
    const list = threads.get(event.threadId);
    if (list) list.push(event);
    else threads.set(event.threadId, [event]);
  }
  const titles = new Map(tasks.map((task) => [task.id, task.title]));
  return [...threads.entries()]
    .flatMap(([threadId, list]): StreamRun[] => {
      const last = list.at(-1);
      const { entries, totals } = buildTranscript(list);
      if (!last || !entries.length) return [];
      const deciding = list.findLast((event) => activityOf(event.type, event.data?.phase) !== null);
      const taskId = list.findLast((event) => event.taskId)?.taskId;
      const activity = deciding ? currentActivity(activityOf(deciding.type, deciding.data?.phase) ?? "idle", deciding.ts, now) : "idle";
      return [{ threadId, agentId: last.agentId ?? "", title: taskId ? (titles.get(taskId) ?? "Ticket") : "Gespräch", projectId: last.projectId || null, activity, lastAt: last.ts, entries, totals }];
    })
    .sort((a, b) => b.lastAt - a.lastAt);
}

export function sumTotals(runs: StreamRun[]): TranscriptTotals {
  const sum: TranscriptTotals = { tokensIn: 0, tokensOut: 0, costUsd: 0, steps: 0, tools: 0 };
  for (const { totals } of runs) for (const key of Object.keys(sum) as (keyof TranscriptTotals)[]) sum[key] += totals[key];
  return sum;
}
