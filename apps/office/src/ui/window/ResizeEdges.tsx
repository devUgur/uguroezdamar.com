"use client";

import { useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { cn } from "@ugur/core";
import { EDGES, type Edge, type Rect } from "./geometry";

const PLACE: Record<Edge, string> = {
  n: "inset-x-4 top-0 h-1.5 cursor-ns-resize",
  s: "inset-x-4 bottom-0 h-1.5 cursor-ns-resize",
  e: "inset-y-4 right-0 w-1.5 cursor-ew-resize",
  w: "inset-y-4 left-0 w-1.5 cursor-ew-resize",
  ne: "top-0 right-0 size-4 cursor-nesw-resize",
  nw: "top-0 left-0 size-4 cursor-nwse-resize",
  se: "right-0 bottom-0 size-4 cursor-nwse-resize",
  sw: "bottom-0 left-0 size-4 cursor-nesw-resize",
};

type Handlers = Record<"onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onLostPointerCapture", (event: ReactPointerEvent<HTMLElement>) => void>;

/** The edges and corners one drags to resize the window; only the bottom right corner shows a grip. */
export function ResizeEdges({ handlers }: { handlers: (edge: Edge) => Handlers }) {
  return (
    <>
      {EDGES.map((edge) => (
        <div key={edge} aria-hidden data-no-drag className={cn("absolute z-20 touch-none", PLACE[edge])} {...handlers(edge)}>
          {edge === "se" ? <span className="absolute right-1 bottom-1 size-2 rounded-br-md border-r-2 border-b-2 border-muted-foreground/25 transition-colors group-hover/window:border-muted-foreground/50" /> : null}
        </div>
      ))}
    </>
  );
}

/** Where the window lands when it is let go here: a frosted outline of the half or of the whole stage. */
export function SnapPreview({ container, rect }: { container: HTMLElement; rect: Rect | null }) {
  const element = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!rect || !element.current) return;
    const { style } = element.current;
    style.setProperty("--snap-x", `${rect.x}px`);
    style.setProperty("--snap-y", `${rect.y}px`);
    style.setProperty("--snap-w", `${rect.w}px`);
    style.setProperty("--snap-h", `${rect.h}px`);
  }, [rect]);
  if (!rect) return null;
  return createPortal(
    <div
      ref={element}
      aria-hidden
      className="pointer-events-none absolute top-(--snap-y) left-(--snap-x) z-8 h-(--snap-h) w-(--snap-w) animate-in rounded-2xl border-2 border-ring/40 bg-ring/10 backdrop-blur-[2px] duration-200 fade-in-0 zoom-in-95 motion-reduce:animate-none"
    />,
    container,
  );
}
