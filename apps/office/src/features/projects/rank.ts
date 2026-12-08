import type { Project } from "./types";

/** The projects in the owner's order (PL7): ranked ones by rank, then the rest by name. */
export function rankOrder<T extends Pick<Project, "rank" | "name">>(projects: readonly T[]): T[] {
  return [...projects].sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name, "de"));
}
