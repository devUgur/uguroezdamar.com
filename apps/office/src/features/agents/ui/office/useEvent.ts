"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

/** A handler that always does the latest, but stays the same function: what gets it need not render again for it. */
export function useEvent<A extends unknown[], R>(handler: (...args: A) => R): (...args: A) => R {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}
