import type { AgentEvent, OfficeTask, Thread } from "../../types";
import { choiceKey } from "../chat/decided";
import { threadKind, type ThreadKind } from "../chat/threadKind";
import { activityOf, currentActivity, type AgentActivity } from "../office/agentState";
import { buildTranscript, type TranscriptEntry, type TranscriptTotals } from "../transcript/transcript";

/** One conversation in the history: everything that happened in it, in order, and what it is about at a glance. */
export interface StreamRun {
  threadId: string;
  agentId: string;
  title: string;
  kind: ThreadKind;
  /** null: the company level. */
  projectId: string | null;
  activity: AgentActivity;
  lastAt: number;
  entries: TranscriptEntry[];
  totals: TranscriptTotals;
  /** The newest answer in one line, as far as it fits. */
  summary: string | null;
  /** The newest answer offers a choice and nothing came after it: it is made in the conversation. */
  choice: { question: string; key: string } | null;
}

/** What the history knows besides the events: the titles of the tickets and the conversations. */
export interface RunContext {
  tasks: readonly Pick<OfficeTask, "id" | "title">[];
  threads: ReadonlyMap<string, Pick<Thread, "title" | "taskId" | "createdBy" | "projectId">>;
}

/** Events newer than loaded ones, older pages and a reload may overlap: each event once, in order. */
export function mergeEvents(known: AgentEvent[], more: AgentEvent[], most = 2_000): AgentEvent[] {
  const byId = new Map(known.map((event) => [event.id, event]));
  for (const event of more) byId.set(event.id, event);
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-most);
}

const SUMMARY = 160;

/** Markdown read aloud in one line: no marks, no line breaks. */
export function excerpt(text: string, most = SUMMARY): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:[-*+>]|\d+\.)\s+/gm, "")
    .replace(/[#*`~|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > most ? `${plain.slice(0, most - 1).trimEnd()}…` : plain;
}

function choiceOf(threadId: string, entries: TranscriptEntry[], activity: AgentActivity): StreamRun["choice"] {
  const last = entries.at(-1);
  if (activity === "working" || last?.kind !== "text" || !last.final || !last.next?.length) return null;
  return { question: last.nextQuestion ?? "Wie geht es weiter?", key: choiceKey(threadId, last.at, last.text) };
}

/**
 * The history as conversations, the newest first. Agents work at the same time, so a run is what one conversation
 * holds; mixing their steps would pair one agent's tool call with another's result.
 */
export function runsOf(events: AgentEvent[], { tasks, threads }: RunContext, now: number): StreamRun[] {
  const byThread = new Map<string, AgentEvent[]>();
  for (const event of events) {
    if (!event.agentId || !event.threadId) continue;
    const list = byThread.get(event.threadId);
    if (list) list.push(event);
    else byThread.set(event.threadId, [event]);
  }
  const titles = new Map(tasks.map((task) => [task.id, task.title]));
  return [...byThread.entries()]
    .flatMap(([threadId, list]): StreamRun[] => {
      const last = list.at(-1);
      const { entries, totals } = buildTranscript(list);
      if (!last || !entries.length) return [];
      const thread = threads.get(threadId);
      const deciding = list.findLast((event) => activityOf(event.type, event.data?.phase) !== null);
      const taskId = thread?.taskId ?? list.findLast((event) => event.taskId)?.taskId ?? null;
      const activity = deciding ? currentActivity(activityOf(deciding.type, deciding.data?.phase) ?? "idle", deciding.ts, now) : "idle";
      const answer = entries.findLast((entry) => entry.kind === "text" && entry.final);
      return [
        {
          threadId,
          agentId: last.agentId ?? "",
          title: thread?.title ?? (taskId ? (titles.get(taskId) ?? "Ticket") : "Gespräch"),
          kind: thread ? threadKind(thread) : taskId ? "ticket" : "talk",
          projectId: thread ? thread.projectId : last.projectId || null,
          activity,
          lastAt: last.ts,
          entries,
          totals,
          summary: answer?.kind === "text" ? excerpt(answer.text) || null : null,
          choice: choiceOf(threadId, entries, activity),
        },
      ];
    })
    .sort((a, b) => b.lastAt - a.lastAt);
}

export function sumTotals(runs: readonly StreamRun[]): TranscriptTotals {
  const sum: TranscriptTotals = { tokensIn: 0, tokensOut: 0, costUsd: 0, steps: 0, tools: 0 };
  for (const { totals } of runs) for (const key of Object.keys(sum) as (keyof TranscriptTotals)[]) sum[key] += totals[key];
  return sum;
}

/** The views of the history: everything, what was said, the tickets, and what waits for Ugur. */
export const RUN_FILTERS = ["all", "talk", "ticket", "open"] as const;
export type RunFilter = (typeof RUN_FILTERS)[number];

/** Whether a run waits for Ugur: an approval, a failure, or a choice not yet made. */
export function waitsForOwner(run: Pick<StreamRun, "activity" | "choice">, decided: (key: string) => boolean): boolean {
  return run.activity === "waiting" || run.activity === "error" || (run.choice !== null && !decided(run.choice.key));
}

export function filterRuns(runs: readonly StreamRun[], filter: RunFilter, decided: (key: string) => boolean): StreamRun[] {
  switch (filter) {
    case "talk":
      return runs.filter((run) => run.kind !== "ticket");
    case "ticket":
      return runs.filter((run) => run.kind === "ticket");
    case "open":
      return runs.filter((run) => waitsForOwner(run, decided));
    default:
      return [...runs];
  }
}
