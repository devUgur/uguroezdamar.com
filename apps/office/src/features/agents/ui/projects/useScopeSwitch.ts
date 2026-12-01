"use client";

import type { ThreadProject } from "../../types";
import { setView } from "../inspector/useInspector";
import { useOfficeScope } from "../office/useOfficeScope";

const manage = () => setView("projects");

/** Where one is, and the ways elsewhere: the same from the sidebar, the bar and the input, also under the settings. */
export function useScopeSwitch(projects: ThreadProject[]) {
  const [scope, change] = useOfficeScope(projects);
  return { scope, project: projects.find((entry) => entry.id === scope) ?? null, change, manage };
}
