import type { OfficeBoard, OfficeScope } from "../../types";
import { phaseOf } from "../initiatives/phase";
import type { Selection } from "./selection";

/** Where a click leads: a place of the inspector, or a conversation of the chats. */
export type OwnerTarget = Selection | { kind: "thread"; id: string };

export interface OwnerItem {
  key: string;
  title: string;
  /** Why it waits, in one line. */
  reason: string;
  target: OwnerTarget;
}

/**
 * Everything in the scope that only Ugur can move on: approvals, tickets, plans, and answers of work an agent handed
 * on (orchestration plan O2), which wait in the conversation it came from. Approvals first, they expire.
 */
export function needsOwner(board: Pick<OfficeBoard, "approvals" | "deliveries" | "initiatives" | "tasks"> & Partial<Pick<OfficeBoard, "answers">>, scope: OfficeScope): OwnerItem[] {
  const tasks = new Map(board.tasks.map((task) => [task.id, task]));
  const approvals = board.approvals
    .filter((approval) => !scope || !approval.projectId || approval.projectId === scope)
    .map((approval): OwnerItem => ({ key: `approval:${approval.id}`, title: approval.summary ?? approval.action, reason: approval.risk === "security" ? "Freigabe, sicherheitsrelevant" : "Freigabe", target: { kind: "approvals" } }));
  const tickets = board.deliveries.flatMap((delivery): OwnerItem[] => {
    if (delivery.status !== "waiting_owner" && delivery.status !== "awaiting_acceptance") return [];
    const task = tasks.get(delivery.taskId);
    if (!task || (scope && task.projectId !== scope)) return [];
    return [{ key: `task:${task.id}`, title: task.title, reason: delivery.status === "awaiting_acceptance" ? "Wartet auf deinen Merge" : "Das Team kommt nicht weiter", target: { kind: "task", id: task.id } }];
  });
  const plans = board.initiatives
    .filter((initiative) => (!scope || initiative.projectId === scope) && phaseOf(initiative).needsOwner)
    .map((initiative): OwnerItem => ({ key: `initiative:${initiative.id}`, title: initiative.title, reason: phaseOf(initiative).text, target: { kind: "initiative", id: initiative.id } }));
  const answers = (board.answers ?? [])
    .filter((answer) => !scope || answer.projectId === scope)
    .map((answer): OwnerItem => ({ key: `answer:${answer.id}`, title: answer.brief, reason: "Antwort im Gespräch", target: { kind: "thread", id: answer.fromThread } }));
  return [...approvals, ...plans, ...tickets, ...answers];
}
