"use client";

import { useCallback, useState } from "react";

/** From the best picture to the one every machine draws smoothly. */
const LEVELS = [
  { dpr: 2, effects: true },
  { dpr: 1.25, effects: true },
  { dpr: 1, effects: false },
] as const;

/**
 * How much the picture may cost. A machine that cannot hold the frame rate gets the next level, and keeps it: going
 * back and forth would be seen. The motion itself never depends on the frame rate.
 */
export function useQuality() {
  const [level, setLevel] = useState(0);
  const decline = useCallback(() => setLevel((current) => Math.min(LEVELS.length - 1, current + 1)), []);
  return { ...LEVELS[level as 0 | 1 | 2], decline };
}
