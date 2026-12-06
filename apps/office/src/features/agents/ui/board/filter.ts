import type { OfficeDelivery, OfficeTask, TaskStatus } from "../../types";

/** What most often matters, as one choice. */
export const QUICK = { all: "Alle", owner: "Braucht dich", running: "Läuft", blocked: "Blockiert" } as const;
export type Quick = keyof typeof QUICK;

export const SORT = { priority: "Priorität", updated: "Zuletzt geändert", title: "Titel" } as const;
export type Sort = keyof typeof SORT;

/** What the board leaves out and how it orders the rest. Empty lists leave out nothing. */
export interface BoardFilter {
  text: string;
  quick: Quick;
  sort: Sort;
  /** Project ids; only offered on the company level. */
  projects: readonly string[];
  /** Agent ids, or NOBODY. */
  agents: readonly string[];
  priorities: readonly OfficeTask["priority"][];
  statuses: readonly TaskStatus[];
}

/** Stands for tickets that belong to no agent. */
export const NOBODY = "__nobody";
export const NO_FILTER: BoardFilter = { text: "", quick: "all", sort: "priority", projects: [], agents: [], priorities: [], statuses: [] };

export const PRIORITY_LABEL: Record<OfficeTask["priority"], string> = { urgent: "dringend", high: "hoch", normal: "normal", low: "niedrig" };
export const PRIORITIES = Object.keys(PRIORITY_LABEL) as OfficeTask["priority"][];
const MOVING = new Set<TaskStatus>(["in_progress", "review", "qa"]);

/** Every word must appear somewhere in title, description or name. */
function says(task: OfficeTask, text: string): boolean {
  const words = text.toLocaleLowerCase("de").split(/\s+/).filter(Boolean);
  const all = `${task.title} ${task.description ?? ""} ${task.agent?.name ?? ""}`.toLocaleLowerCase("de");
  return words.every((word) => all.includes(word));
}

/** Whether a ticket belongs to the quick choice; `delivery` is its open way through the team. */
function matches(task: OfficeTask, quick: Quick, delivery: OfficeDelivery | undefined): boolean {
  switch (quick) {
    case "owner":
      return delivery?.status === "waiting_owner" || delivery?.status === "awaiting_acceptance";
    case "running":
      return delivery?.status === "running" || MOVING.has(task.status);
    case "blocked":
      return task.status === "blocked";
    default:
      return true;
  }
}

const ORDER: Record<Sort, (a: OfficeTask, b: OfficeTask) => number> = {
  priority: (a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || b.updatedAt - a.updatedAt,
  updated: (a, b) => b.updatedAt - a.updatedAt,
  title: (a, b) => a.title.localeCompare(b.title, "de"),
};

export function filterTasks(tasks: OfficeTask[], filter: BoardFilter, deliveries: OfficeDelivery[] = []): OfficeTask[] {
  const open = new Map(deliveries.map((delivery) => [delivery.taskId, delivery]));
  return tasks
    .filter(
      (task) =>
        matches(task, filter.quick, open.get(task.id)) &&
        (!filter.projects.length || filter.projects.includes(task.projectId ?? "")) &&
        (!filter.agents.length || filter.agents.includes(task.agent?.id ?? NOBODY)) &&
        (!filter.priorities.length || filter.priorities.includes(task.priority)) &&
        (!filter.statuses.length || filter.statuses.includes(task.status)) &&
        says(task, filter.text),
    )
    .sort(ORDER[filter.sort]);
}

/** How many tickets each quick choice would show. */
export function quickCounts(tasks: OfficeTask[], filter: BoardFilter, deliveries: OfficeDelivery[]): Record<Quick, number> {
  const count = (quick: Quick) => filterTasks(tasks, { ...filter, quick }, deliveries).length;
  return { all: count("all"), owner: count("owner"), running: count("running"), blocked: count("blocked") };
}

/** How many choices of the menu are active; search and quick choice are seen anyway. */
export function activeChoices(filter: BoardFilter): number {
  return filter.projects.length + filter.agents.length + filter.priorities.length + filter.statuses.length;
}

export function toggled<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];
}
