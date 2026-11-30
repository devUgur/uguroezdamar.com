import type { OfficeBoard, OfficeScope } from "../../types";
import { phaseOf } from "../initiatives/phase";
import type { Selection } from "./selection";

export interface OwnerItem {
  key: string;
  title: string;
  /** Why it waits, in one line. */
  reason: string;
  target: Selection;
}

/** Everything in the scope that only Ugur can move on: approvals, tickets and plans. Approvals first, they expire. */
export function needsOwner(board: Pick<OfficeBoard, "approvals" | "deliveries" | "initiatives" | "tasks">, scope: OfficeScope): OwnerItem[] {
  const tasks = new Map(board.tasks.map((task) => [task.id, task]));
  const approvals = board.approvals
    .filter((approval) => !scope || !approval.projectId || approval.projectId === scope)
    .map((approval): OwnerItem => ({ key: `approval:${approval.id}`, title: approval.summary ?? approval.action, reason: approval.risk === "security" ? "Freigabe, sicherheitsrelevant" : "Freigabe", target: { kind: "approvals" } }));
  const tickets = board.deliveries.flatMap((delivery): OwnerItem[] => {
    if (delivery.status !== "waiting_owner" && delivery.status !== "awaiting_acceptance") return [];
    const task = tasks.get(delivery.taskId);
    if (!task || (scope && task.projectId !== scope)) return [];
    return [{ key: `task:${task.id}`, title: task.title, reason: delivery.status === "awaiting_acceptance" ? "Bereit zur Abnahme" : "Das Team kommt nicht weiter", target: { kind: "task", id: task.id } }];
  });
  const plans = board.initiatives
    .filter((initiative) => (!scope || initiative.projectId === scope) && phaseOf(initiative).needsOwner)
    .map((initiative): OwnerItem => ({ key: `initiative:${initiative.id}`, title: initiative.title, reason: phaseOf(initiative).text, target: { kind: "initiative", id: initiative.id } }));
  return [...approvals, ...plans, ...tickets];
}
