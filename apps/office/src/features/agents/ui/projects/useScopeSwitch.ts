"use client";

import { useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { OfficeScope, ThreadProject } from "../../types";
import { useInspector } from "../inspector/useInspector";
import { useOfficeScope } from "../office/useOfficeScope";

/** Where one is, and the ways elsewhere: the same from the sidebar, the bar and the input. */
export function useScopeSwitch(projects: ThreadProject[]) {
  const pathname = usePathname();
  const router = useRouter();
  const [scope, setScope] = useOfficeScope(projects);
  const { setView } = useInspector();
  const inSettings = pathname.startsWith("/settings");
  const away = inSettings || pathname.startsWith("/chat");

  const change = useCallback(
    (next: OfficeScope) => {
      // The chats filter by the same scope; the settings belong to every project, so one leaves them.
      if (inSettings) router.push(next ? `/?project=${encodeURIComponent(next)}` : "/");
      else setScope(next);
    },
    [inSettings, router, setScope],
  );
  const manage = useCallback(() => {
    if (away) router.push(scope ? `/?project=${encodeURIComponent(scope)}&view=projects` : "/?view=projects");
    else setView("projects");
  }, [away, router, scope, setView]);

  return { scope, project: projects.find((entry) => entry.id === scope) ?? null, change, manage };
}
