"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

interface Stage {
  /** The part of the office beside sidebar and inspector; null until it is there. */
  element: HTMLElement | null;
  setElement: (element: HTMLElement | null) => void;
}

const StageContext = createContext<Stage>({ element: null, setElement: () => undefined });

/** Every menu lies on the same stage, whichever feature or route it comes from. */
export function StageProvider({ children }: { children: ReactNode }) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const stage = useMemo(() => ({ element, setElement }), [element]);
  return <StageContext.Provider value={stage}>{children}</StageContext.Provider>;
}

export function useStage(): Stage {
  return useContext(StageContext);
}
