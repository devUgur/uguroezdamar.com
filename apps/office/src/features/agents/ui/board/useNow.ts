"use client";

import { useEffect, useState } from "react";

/** The time, renewed while the component shows something that runs. Null on the server, so nothing differs on hydration. */
export function useNow(active: boolean, everyMs = 15_000): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [active, everyMs]);
  return now;
}
