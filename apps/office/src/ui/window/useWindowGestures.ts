"use client";

import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { clampRect, resizeRect, snapZone, unsnapped, type Edge, type Mode, type Rect, type Size } from "./geometry";

/** What a gesture ends in: a rectangle of its own, or one of the modes that fill the stage. */
export type GestureEnd = { rect: Rect; mode: "normal" } | { mode: Exclude<Mode, "normal"> };

interface Gesture {
  kind: "move" | Edge;
  pointer: { x: number; y: number };
  start: Rect;
  /** Whether the window left its mode and has its own rectangle again. */
  loose: boolean;
  /** Past the slop: a drag, not a click. Kept here and not only in state: a quick release must not read an old render. */
  moving: boolean;
  zone: Exclude<Mode, "normal"> | null;
  last: Rect;
}

interface Options {
  stage: HTMLElement | null;
  size: Size | null;
  /** What is drawn now, and the window's own rectangle behind a mode. */
  shown: Rect | null;
  normal: Rect | null;
  mode: Mode;
  /** Draws a rectangle at once, without a render: called on every movement of the pointer. */
  draw: (rect: Rect) => void;
  onEnd: (end: GestureEnd) => void;
}

/** Below this distance a press on the bar is a click, not a drag: a double click still fills the stage. */
const SLOP = 4;
/** What starts no drag on the bar: its buttons, fields and menus. */
const INTERACTIVE = "button, a, input, select, textarea, [role=menuitem], [data-no-drag]";

/**
 * Moving the window by its bar and resizing it by its edges, with the pointer captured, so it follows beyond the stage.
 * The rectangle is drawn directly while it moves and stored once it is let go; dragged against an edge of the stage it
 * shows where it would snap.
 */
export function useWindowGestures({ stage, size, shown, normal, mode, draw, onEnd }: Options) {
  const gesture = useRef<Gesture | null>(null);
  const [zone, setZone] = useState<Exclude<Mode, "normal"> | null>(null);
  const [active, setActive] = useState(false);

  const local = useCallback(
    (event: { clientX: number; clientY: number }) => {
      const box = stage?.getBoundingClientRect();
      return { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) };
    },
    [stage],
  );

  const begin = useCallback(
    (kind: Gesture["kind"], event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !shown || !size) return;
      if (kind === "move" && (event.target as HTMLElement).closest(INTERACTIVE)) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      gesture.current = { kind, pointer: local(event), start: shown, loose: mode === "normal", moving: false, zone: null, last: shown };
    },
    [shown, size, mode, local],
  );

  const move = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const now = gesture.current;
      if (!now || !size) return;
      const pointer = local(event);
      const dx = pointer.x - now.pointer.x;
      const dy = pointer.y - now.pointer.y;
      if (!now.moving) {
        if (Math.hypot(dx, dy) < SLOP) return;
        now.moving = true;
        setActive(true);
      }
      if (now.kind === "move") {
        // Out of a mode the window takes its own size back and goes on from there.
        if (!now.loose) {
          now.start = unsnapped(normal ?? now.start, now.start, now.pointer, size);
          now.loose = true;
        }
        now.last = clampRect({ ...now.start, x: now.start.x + dx, y: now.start.y + dy }, size);
        now.zone = snapZone(pointer, size);
        setZone(now.zone);
      } else {
        now.last = resizeRect(now.start, now.kind, dx, dy, size);
      }
      draw(now.last);
    },
    [size, local, normal, draw],
  );

  const end = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const now = gesture.current;
      gesture.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      if (!now?.moving) return;
      setActive(false);
      setZone(null);
      if (now.kind === "move" && now.zone) onEnd({ mode: now.zone });
      else onEnd({ rect: now.last, mode: "normal" });
    },
    [onEnd],
  );

  /** The handlers of the bar, and those of one edge or corner. */
  const handlers = (kind: Gesture["kind"]) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => begin(kind, event),
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
  });

  return { handlers, zone, dragging: active };
}
