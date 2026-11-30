import type { OfficeTask, TaskStatus } from "../../types";

/** What the board leaves out. Empty lists leave out nothing. */
export interface BoardFilter {
  text: string;
  /** Agent ids, or NOBODY. */
  agents: readonly string[];
  priorities: readonly OfficeTask["priority"][];
  statuses: readonly TaskStatus[];
}

/** Stands for tickets that belong to no agent. */
export const NOBODY = "__nobody";
export const NO_FILTER: BoardFilter = { text: "", agents: [], priorities: [], statuses: [] };

export const PRIORITY_LABEL: Record<OfficeTask["priority"], string> = { urgent: "dringend", high: "hoch", normal: "normal", low: "niedrig" };
export const PRIORITIES = Object.keys(PRIORITY_LABEL) as OfficeTask["priority"][];

/** Every word must appear somewhere in title, description or name. */
function says(task: OfficeTask, text: string): boolean {
  const words = text.toLocaleLowerCase("de").split(/\s+/).filter(Boolean);
  const all = `${task.title} ${task.description ?? ""} ${task.agent?.name ?? ""}`.toLocaleLowerCase("de");
  return words.every((word) => all.includes(word));
}

export function filterTasks(tasks: OfficeTask[], filter: BoardFilter): OfficeTask[] {
  return tasks.filter(
    (task) =>
      (!filter.agents.length || filter.agents.includes(task.agent?.id ?? NOBODY)) &&
      (!filter.priorities.length || filter.priorities.includes(task.priority)) &&
      (!filter.statuses.length || filter.statuses.includes(task.status)) &&
      says(task, filter.text),
  );
}

/** How many choices of the menu are active; the search has its own field. */
export function activeChoices(filter: BoardFilter): number {
  return filter.agents.length + filter.priorities.length + filter.statuses.length;
}

export function toggled<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];
}
