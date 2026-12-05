"use client";

import { useEffect, useState } from "react";

/**
 * True while `value` is, and for `ms` after it ends: for what leaves with an animation and must be gone before the
 * next thing comes. Comes back at once.
 */
export function useLinger(value: boolean, ms: number): boolean {
  const [lingering, setLingering] = useState(value);
  if (value && !lingering) setLingering(true);
  useEffect(() => {
    if (value || !lingering) return;
    const timer = setTimeout(() => setLingering(false), ms);
    return () => clearTimeout(timer);
  }, [value, lingering, ms]);
  return value || lingering;
}
