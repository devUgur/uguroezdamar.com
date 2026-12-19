import type { Mode } from "@/src/lib/mode";
import type { AutonomyLevel, OfficeBoard, ThreadProject } from "../../types";
import { tasksInScope } from "../board/board";
import type { Ticket } from "../board/tickets";
import { needsOwner } from "../inspector/needsOwner";

const MOVING = new Set(["in_progress", "review", "qa"]);

/** How a project stands right now. */
export interface ProjectState {
  project: ThreadProject;
  open: number;
  running: number;
  blocked: number;
  /** What waits for Ugur. */
  waiting: number;
  costUsd: number | null;
  level: AutonomyLevel | null;
  /** How the project runs; null when the API did not say. */
  mode: Mode | null;
  /** Who works on one of its tickets. */
  people: string[];
}

/** Every project with its work, the busiest first. */
export function projectStates(board: OfficeBoard, projects: ThreadProject[], tickets: Readonly<Record<string, Ticket>>): ProjectState[] {
  return projects
    .map((project): ProjectState => {
      const open = tasksInScope(board.tasks, project.id).filter((task) => task.status !== "done");
      return {
        project,
        open: open.length,
        running: open.filter((task) => MOVING.has(task.status)).length,
        blocked: open.filter((task) => task.status === "blocked").length,
        // Approvals without a project belong to the company, not to each of them.
        waiting: needsOwner({ ...board, approvals: board.approvals.filter((approval) => approval.projectId === project.id) }, project.id).length,
        costUsd: board.usage ? (board.usage.byProject[project.id]?.costUsd ?? 0) : null,
        level: board.policies ? (board.policies.projects.find((entry) => entry.projectId === project.id)?.level ?? board.policies.defaultLevel) : null,
        mode: board.policies?.projects.find((entry) => entry.projectId === project.id)?.mode ?? null,
        people: Object.keys(tickets).filter((id) => tickets[id]?.projectId === project.id),
      };
    })
    .sort((a, b) => b.running - a.running || b.open - a.open || a.project.name.localeCompare(b.project.name, "de"));
}

/** Somebody who works in another project than the one of the scope. */
export function isElsewhere(ticket: Ticket | null | undefined, scope: string | null): boolean {
  return scope !== null && Boolean(ticket?.projectId) && ticket?.projectId !== scope;
}
