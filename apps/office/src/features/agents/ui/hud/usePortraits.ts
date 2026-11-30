"use client";

import { useEffect, useMemo, useState } from "react";
import { useThemeChoice } from "@ugur/ui";
import type { AgentSummary } from "../../types";

const NONE: Readonly<Record<string, string>> = {};
/** Raised when figures or colors change: then the stored pictures are drawn anew. */
const VERSION = 1;

function stored(key: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return value && typeof value === "object" ? (value as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/**
 * The faces of the team by agent id. They are drawn once, after the world has started, and stay in this browser; until
 * then, and where nothing can draw them, the initials show.
 */
export function usePortraits(agents: AgentSummary[], worldReady: boolean): Readonly<Record<string, string>> {
  const { resolvedTheme } = useThemeChoice();
  const key = JSON.stringify(agents.map(({ id, role }) => ({ id, role })));
  const team = useMemo(() => JSON.parse(key) as { id: string; role: string }[], [key]);
  const [portraits, setPortraits] = useState(NONE);

  useEffect(() => {
    if (!resolvedTheme) return;
    const storage = `office-portraits-${VERSION}-${resolvedTheme}`;
    const known = stored(storage);
    setPortraits(known);
    const missing = team.filter(({ id }) => !known[id]);
    if (!worldReady || !missing.length) return;
    let cancelled = false;
    Promise.all([import("./portraits"), import("../world/palette")])
      .then(([{ drawPortraits }, { readWorldColors }]) => drawPortraits(missing, readWorldColors(), () => cancelled))
      .then((drawn) => {
        if (cancelled) return;
        const all = { ...known, ...drawn };
        setPortraits(all);
        try {
          localStorage.setItem(storage, JSON.stringify(all));
        } catch {
          /* storage may be full or blocked: they are drawn again next time */
        }
      })
      // The initials stay.
      .catch((error: unknown) => console.warn("portraits not drawn", error));
    return () => {
      cancelled = true;
    };
  }, [team, worldReady, resolvedTheme]);

  return portraits;
}
