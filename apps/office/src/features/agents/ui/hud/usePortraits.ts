"use client";

import { useEffect, useMemo, useState } from "react";
import { useThemeChoice } from "@ugur/ui";
import type { AgentSummary } from "../../types";

const NONE: Readonly<Record<string, string>> = {};
/** The world comes first; the faces follow when it has started. */
const DELAY_MS = 1_200;

/** The faces of the team by agent id. Empty until they are drawn, and for good where nothing can draw them. */
export function usePortraits(agents: AgentSummary[], canDraw: boolean | null): Readonly<Record<string, string>> {
  const { resolvedTheme } = useThemeChoice();
  const key = JSON.stringify(agents.map(({ id, role }) => ({ id, role })));
  const team = useMemo(() => JSON.parse(key) as { id: string; role: string }[], [key]);
  const [portraits, setPortraits] = useState(NONE);

  useEffect(() => {
    if (!canDraw) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      Promise.all([import("./portraits"), import("../world/palette")]).then(
        ([{ drawPortraits }, { readWorldColors }]) => {
          if (!cancelled) setPortraits(drawPortraits(team, readWorldColors()));
        },
        // The initials stay.
        (error: unknown) => console.warn("portraits not drawn", error),
      );
    }, DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [team, canDraw, resolvedTheme]);

  return portraits;
}
