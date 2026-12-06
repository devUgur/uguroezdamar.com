"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@ugur/core";
import type { LucideIcon } from "lucide-react";
import type { WindowControl } from "./control";
import { centered, defaultRect, modeRect, type Mode, type Rect } from "./geometry";
import { afterwards, arrive, dockButton, fadeAway, flyToDock, useStageSize } from "./motion";
import { usePlacement } from "./placement";
import { ResizeEdges, SnapPreview } from "./ResizeEdges";
import { TrafficLights } from "./TrafficLights";
import { useWindowGestures, type GestureEnd } from "./useWindowGestures";
import { WindowMenu } from "./WindowMenu";

export interface WindowFrameProps {
  /** Names the window: its place is kept under it. */
  id: string;
  control: WindowControl;
  container: HTMLElement;
  icon: LucideIcon;
  title: string;
  /** Beside the title, smaller: where the window looks, such as the project. */
  subtitle?: string;
  description: string;
  toolbar?: ReactNode;
  children: ReactNode;
}

/** Sets the rectangle as variables of the element: it moves without a render, and its classes read them. */
function place(element: HTMLElement | null, rect: Rect) {
  if (!element) return;
  element.style.setProperty("--win-x", `${rect.x}px`);
  element.style.setProperty("--win-y", `${rect.y}px`);
  element.style.setProperty("--win-w", `${rect.w}px`);
  element.style.setProperty("--win-h", `${rect.h}px`);
}

function stopAll(element: HTMLElement) {
  for (const animation of element.getAnimations()) if (!(animation instanceof CSSTransition)) animation.cancel();
}

/**
 * A window on the stage, as on a desktop: dragged by its bar, resized at its edges and corners, snapped to a half or the
 * whole stage at an edge, minimized into its button in the bar and back. Where it lies is kept per window in this
 * browser; the menu of the bar brings back the default. It is mounted while it is open or minimized, so nothing in it
 * is lost while it waits.
 */
export function WindowFrame({ id, control, container, icon: Icon, title, subtitle, description, toolbar, children, onClosed }: WindowFrameProps & { onClosed: () => void }) {
  const { state, front, layer, order, hidden, onFocus, onClose, onMinimize } = control;
  const element = useRef<HTMLElement>(null);
  const before = useRef<Element | null>(null);
  const titleId = useId();
  const descriptionId = useId();
  const size = useStageSize(container);
  const [placement, setPlacement] = usePlacement(id);
  const [parked, setParked] = useState(state === "minimized");
  const [menu, setMenu] = useState(false);

  const mode: Mode = placement?.mode ?? "normal";
  const normal = size ? (placement?.rect ?? defaultRect(size, order)) : null;
  const shown = size && normal ? modeRect(mode, normal, size) : null;
  const draw = useCallback((rect: Rect) => place(element.current, rect), []);
  const onEnd = useCallback((end: GestureEnd) => setPlacement(end.mode === "normal" ? { rect: end.rect, mode: "normal" } : { mode: end.mode }), [setPlacement]);
  const { handlers, zone, dragging } = useWindowGestures({ stage: container, size, shown, normal, mode, draw, onEnd });

  // The element exists only once the stage is measured and the window has a place.
  const ready = shown !== null;
  useLayoutEffect(() => {
    if (shown && !dragging) draw(shown);
  }, [shown?.x, shown?.y, shown?.w, shown?.h, dragging, draw]);
  useLayoutEffect(() => {
    element.current?.style.setProperty("--win-z", String(layer));
  }, [layer, ready]);

  // Arriving takes the focus; leaving gives it back to whatever had it, unless one went on elsewhere.
  useEffect(() => {
    const node = element.current;
    if (!ready || !node) return;
    before.current = document.activeElement;
    if (state === "open") {
      node.focus({ preventScroll: true });
      arrive(node);
    }
    return () => {
      if ((node.contains(document.activeElement) || document.activeElement === document.body) && before.current instanceof HTMLElement) before.current.focus({ preventScroll: true });
    };
  }, [ready]);

  // Into the bar and back out of it; closing fades and then unmounts.
  const previous = useRef(state);
  useLayoutEffect(() => {
    const node = element.current;
    const was = previous.current;
    previous.current = state;
    if (!node || was === state) return;
    stopAll(node);
    if (state === "minimized") {
      if (node.contains(document.activeElement)) dockButton(id)?.focus({ preventScroll: true });
      return afterwards(flyToDock(node, id, "in"), () => setParked(true));
    }
    if (state === "closed") {
      if (was === "minimized") return onClosed();
      return afterwards(fadeAway(node), onClosed);
    }
    setParked(false);
    if (was === "minimized") flyToDock(node, id, "out").finished.then(() => stopAll(node), () => undefined);
    else arrive(node);
  }, [state, id, onClosed]);

  // Coming to the front by the bar or the keyboard takes the focus; a click inside has put it where it belongs.
  useEffect(() => {
    if (!front || state !== "open") return;
    const frame = requestAnimationFrame(() => {
      const node = element.current;
      if (node && !node.contains(document.activeElement)) node.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [front, state]);

  if (!shown || !size || !normal) return null;
  const away = hidden || parked;
  const toggleMax = () => setPlacement({ mode: mode === "max" ? "normal" : "max" });

  return (
    <>
      <SnapPreview container={container} rect={zone ? modeRect(zone, normal, size) : null} />
      <section
        ref={element}
        role="dialog"
        aria-modal={false}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        inert={away || state === "closed"}
        data-window={id}
        data-front={front || undefined}
        data-dragging={dragging || undefined}
        data-mode={mode}
        onPointerDownCapture={() => (front ? undefined : onFocus())}
        onKeyDown={(event) => {
          // Menus and fields inside close themselves first: they mark the key as handled.
          if (event.key === "Escape" && !event.defaultPrevented) {
            event.stopPropagation();
            onClose();
          }
        }}
        className={cn(
          "group/window @container pointer-events-auto absolute top-(--win-y) left-(--win-x) z-(--win-z) flex h-(--win-h) w-(--win-w) flex-col overflow-hidden rounded-2xl border border-border/60 bg-background/85 text-foreground shadow-xl outline-none backdrop-blur-md contrast-more:bg-background",
          "transition-[left,top,width,height,box-shadow] duration-200 ease-out motion-reduce:transition-none data-dragging:z-9 data-dragging:transition-none data-dragging:select-none",
          "data-front:shadow-2xl data-front:ring-1 data-front:ring-foreground/5 data-[mode=max]:rounded-xl",
          away && "invisible",
        )}
      >
        <header
          className="flex h-11 shrink-0 touch-none items-center gap-3 border-b border-border/60 bg-surface/50 pr-2 pl-3.5 select-none"
          onDoubleClick={(event) => {
            if (!(event.target as HTMLElement).closest("button, a, input, select, textarea, [data-no-drag]")) toggleMax();
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            setMenu(true);
          }}
          {...handlers("move")}
        >
          <TrafficLights active={front} maximized={mode === "max"} onClose={onClose} onMinimize={onMinimize} onZoom={toggleMax} />
          <div className="flex min-w-0 items-center gap-2">
            <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <h2 id={titleId} className={cn("truncate font-serif text-base leading-none transition-colors", !front && "text-muted-foreground")}>
              {title}
            </h2>
            {subtitle ? <span className="hidden truncate rounded-full border border-border/60 px-2 py-0.5 font-mono text-[0.6875rem] leading-none text-muted-foreground @md:inline">{subtitle}</span> : null}
            <p id={descriptionId} className="sr-only">
              {description}
            </p>
          </div>
          <div className="ml-auto flex min-w-0 items-center gap-1.5">
            {toolbar}
            <WindowMenu
              open={menu}
              onOpenChange={setMenu}
              mode={mode}
              moved={placement?.rect !== null || mode !== "normal"}
              onMode={(next) => setPlacement({ mode: next })}
              onCenter={() => setPlacement({ rect: centered(normal, size), mode: "normal" })}
              onMinimize={onMinimize}
              onReset={() => setPlacement(null)}
            />
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        {mode === "max" ? null : <ResizeEdges handlers={handlers} />}
      </section>
    </>
  );
}

