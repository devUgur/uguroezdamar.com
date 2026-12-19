import type { ReactNode } from "react";
import { cn } from "@ugur/core";

/**
 * How a part of the bottom row comes and goes: in with a long, soft glide from its own edge, out quickly towards it.
 * Only opacity and translate change, which the browser moves without the main thread. Reduced motion only fades.
 */
function glide(away: boolean, from: "right" | "below", delay: "delay-0" | "delay-75"): string {
  const off = from === "right" ? "translate-x-[calc(100%+var(--stage-edge))]" : "translate-y-[calc(100%+var(--stage-edge))]";
  return cn(
    "transition-[opacity,translate] motion-reduce:translate-none motion-reduce:transition-opacity",
    away ? cn(off, "opacity-0 duration-200 ease-in") : cn("duration-500 ease-glide", delay),
  );
}

interface StageBottomRowProps {
  /** A menu or the drawer from below takes the place of this row: it steps aside and takes no input. */
  docked: boolean;
  /** Places and camera, upright on the right edge. */
  side: ReactNode;
  /** The central input with what belongs above it; null while the inspector's conversation is the input. */
  input: ReactNode | null;
}

/**
 * The bottom row of the stage. Places and camera stand upright on the right edge, the central input lies below them
 * across the bottom; where the stage is wide, both share one row. Each part comes from its own edge: places and camera
 * from the right, the input from below, a moment later. As a drawer from below the inspector only covers this row,
 * which stays: closing it brings the row back as it was, without building it anew while the drawer moves.
 */
export function StageBottomRow({ docked, side, input }: StageBottomRowProps) {
  return (
    <div
      inert={docked}
      className={cn(
        "absolute inset-x-(--stage-edge) bottom-(--stage-edge) grid grid-cols-[auto_minmax(0,1fr)_auto] items-end gap-2 @5xl/stage:grid-cols-[1fr_minmax(0,42rem)_1fr]",
        docked && "pointer-events-none",
      )}
    >
      <div className={cn("pointer-events-auto col-start-3 row-start-1 flex flex-col items-end gap-2 justify-self-end", glide(docked, "right", "delay-0"))}>{side}</div>
      {input === null ? null : (
        <div className={cn("col-span-3 row-start-2 flex w-full min-w-0 flex-col gap-2 justify-self-center @5xl/stage:col-span-1 @5xl/stage:col-start-2 @5xl/stage:row-start-1", glide(docked, "below", "delay-75"))}>
          {input}
        </div>
      )}
    </div>
  );
}
