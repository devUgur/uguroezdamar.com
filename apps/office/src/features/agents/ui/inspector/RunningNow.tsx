"use client";

import Link from "next/link";
import type { AgentSummary, OfficeBoard, OfficeScope } from "../../types";
import { progressLine, runningStep } from "../board/progress";
import { useNow } from "../board/useNow";
import type { Selection } from "./selection";

interface RunningNowProps {
  board: Pick<OfficeBoard, "deliveries" | "tasks">;
  scope: OfficeScope;
  agents: AgentSummary[];
  onSelect: (selection: Selection) => void;
}

/** The tickets the team works on at this moment, each with who does what and since when. */
export function RunningNow({ board, scope, agents, onSelect }: RunningNowProps) {
  const running = board.deliveries.flatMap((delivery) => {
    const step = runningStep(delivery);
    const task = step && board.tasks.find((entry) => entry.id === delivery.taskId);
    return step && task && (!scope || task.projectId === scope) ? [{ step, task }] : [];
  });
  const now = useNow(running.length > 0);
  if (!running.length) return null;
  return (
    <section aria-labelledby="inspector-running" className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
      <h3 id="inspector-running" className="flex items-baseline justify-between font-sans text-sm font-medium">
        Läuft gerade <span className="font-mono">{running.length}</span>
      </h3>
      <ul className="flex flex-col divide-y divide-border">
        {running.map(({ step, task }) => (
          <li key={step.threadId} className="flex items-start gap-2">
            <button type="button" onClick={() => onSelect({ kind: "task", id: task.id })} className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-sm py-2 text-left hover:underline hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="line-clamp-2 text-sm">{task.title}</span>
              <span className="text-xs text-muted-foreground">
                {agents.find((agent) => agent.id === step.agentId)?.name ?? step.agentId} · {progressLine(step, now)}
              </span>
            </button>
            {/* Every step of the run as it happens: messages, tools, tokens (ADR 0049). */}
            <Link href={`/chat/${step.threadId}`} className="shrink-0 py-2 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Live
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
