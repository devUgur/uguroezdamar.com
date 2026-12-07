"use client";

import { cn } from "@ugur/core";
import { ThreadLink } from "../chat/ThreadLink";
import type { AgentSummary, OfficeBoard, OfficeScope } from "../../types";
import { progressLine, runningStep } from "../board/progress";
import { useNow } from "../board/useNow";
import { ProjectName } from "../projects/marks";
import { groupTitle, rowButton, rowList } from "./frame";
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
    <section aria-labelledby="inspector-running" className="flex flex-col gap-2">
      <h3 id="inspector-running" className={cn(groupTitle, "flex items-center gap-2")}>
        Läuft gerade <span className="font-mono">{running.length}</span>
      </h3>
      <ul className={rowList}>
        {running.map(({ step, task }) => (
          <li key={step.threadId} className="flex items-start gap-2">
            <button type="button" onClick={() => onSelect({ kind: "task", id: task.id })} className={cn(rowButton, "min-w-0 flex-1")}>
              {!scope || task.key ? (
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  {scope ? null : <ProjectName id={task.projectId} />}
                  {task.key ? <span className="shrink-0 font-mono">{task.key}</span> : null}
                </span>
              ) : null}
              <span className="line-clamp-2 text-sm">{task.title}</span>
              <span className="text-xs text-muted-foreground">
                {agents.find((agent) => agent.id === step.agentId)?.name ?? step.agentId} · {progressLine(step, now)}
              </span>
            </button>
            {/* Every step of the run as it happens: messages, tools, tokens (ADR 0049). */}
            <ThreadLink threadId={step.threadId} className="shrink-0 py-2 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Live
            </ThreadLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
