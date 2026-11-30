import type { OfficeBoard } from "../../types";
import { runningStep } from "./progress";

const ACTIVE = new Set(["in_progress", "review", "qa"]);

export interface Ticket {
  id: string;
  title: string;
  projectId: string | null;
}

/** What each agent works on right now, by agent id: the running step first, then the open ticket assigned to it. */
export function currentTickets(board: Pick<OfficeBoard, "tasks" | "deliveries">): Record<string, Ticket> {
  const tickets: Record<string, Ticket> = {};
  for (const task of board.tasks) if (task.agent && ACTIVE.has(task.status)) tickets[task.agent.id] ??= { id: task.id, title: task.title, projectId: task.projectId };
  for (const delivery of board.deliveries) {
    const step = runningStep(delivery);
    const task = step && board.tasks.find((entry) => entry.id === delivery.taskId);
    if (step && task) tickets[step.agentId] = { id: task.id, title: task.title, projectId: task.projectId };
  }
  return tickets;
}
