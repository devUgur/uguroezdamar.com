"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { cn } from "@ugur/core";
import type { ThreadProject } from "../../types";
import { projectTones, type ProjectTone } from "./tones";

/** Written out, so Tailwind finds the classes. */
const FILL: Record<ProjectTone, string> = {
  1: "bg-project-1",
  2: "bg-project-2",
  3: "bg-project-3",
  4: "bg-project-4",
  5: "bg-project-5",
  6: "bg-project-6",
  7: "bg-project-7",
  8: "bg-project-8",
};

interface Marks {
  names: Readonly<Record<string, string>>;
  tones: Readonly<Record<string, ProjectTone>>;
}

const ProjectMarks = createContext<Marks>({ names: {}, tones: {} });

/** Name and color of every project, for whatever shows one. */
export function ProjectMarksProvider({ projects, children }: { projects: ThreadProject[]; children: ReactNode }) {
  const marks = useMemo<Marks>(() => ({ names: Object.fromEntries(projects.map(({ id, name }) => [id, name])), tones: projectTones(projects.map(({ id }) => id)) }), [projects]);
  return <ProjectMarks.Provider value={marks}>{children}</ProjectMarks.Provider>;
}

export function useProjectNames(): Marks["names"] {
  return useContext(ProjectMarks).names;
}

export function useProjectTones(): Marks["tones"] {
  return useContext(ProjectMarks).tones;
}

/** The color of a project as a small square; the company level and unknown projects are gray. */
export function ProjectDot({ id, className }: { id: string | null; className?: string }) {
  const tone = useProjectTones()[id ?? ""];
  return <span aria-hidden className={cn("size-2.5 shrink-0 rounded-xs", tone ? FILL[tone] : "bg-muted-foreground/40", className)} />;
}

/** Color and name of a project in one line. */
export function ProjectName({ id, className }: { id: string | null; className?: string }) {
  const { names } = useContext(ProjectMarks);
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      <ProjectDot id={id} className="size-2" />
      <span className="truncate">{id ? (names[id] ?? id) : "ohne Projekt"}</span>
    </span>
  );
}
