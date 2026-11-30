"use client";

import { useCallback, useMemo, useState } from "react";

/** Pixels per CSS pixel, from the sharpest picture to the one every machine draws smoothly. */
const LEVELS = [1.75, 1.4, 1.1, 0.85] as const;

/** "auto" follows the machine; the others are fixed by whoever looks. */
export type Quality = "auto" | "high" | "low";

/**
 * How sharp the picture is. A machine that cannot hold the frame rate gets fewer pixels; one with time to spare gets
 * more again, but never a level that was already too much. The motion itself never depends on the frame rate.
 */
export function useQuality(wanted: Quality) {
  const [state, setState] = useState({ level: 1, best: 0 });
  const decline = useCallback(() => setState(({ level }) => ({ level: Math.min(LEVELS.length - 1, level + 1), best: Math.min(LEVELS.length - 1, level + 1) })), []);
  const incline = useCallback(() => setState((current) => ({ ...current, level: Math.max(current.best, current.level - 1) })), []);
  const bounds = useCallback((refresh: number): [number, number] => (refresh > 100 ? [72, 100] : [48, 57]), []);
  const native = typeof window === "undefined" ? 1 : window.devicePixelRatio;
  const level = wanted === "high" ? 0 : wanted === "low" ? LEVELS.length - 1 : state.level;
  return useMemo(() => ({ dpr: Math.min(native, LEVELS[level] ?? 1), decline, incline, bounds }), [native, level, decline, incline, bounds]);
}
