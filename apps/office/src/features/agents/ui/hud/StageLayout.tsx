"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { cn } from "@ugur/core";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup, Sheet, SheetContent, SheetDescription, SheetTitle, type PanelHandle } from "@ugur/ui";
import { FrameProvider } from "../inspector/frame";

/** Below this width the inspector is closed, not narrow. */
const SMALLEST = 300;
const LEAST_WORLD = 420;
/** As long as the panel takes to come and go: the same as the sidebar. */
const MOVE_MS = 200;

interface StageLayoutProps {
  /** Whether there is room for a panel beside the world; null until the browser is known. */
  desktop: boolean | null;
  open: boolean;
  width: number;
  onOpenChange: (open: boolean) => void;
  /** A new width, once the handle is let go. */
  onWidth: (width: number) => void;
  /** The pixels of the world that sidebar and inspector cover, on every change while they move. */
  onCover: (cover: { left?: number; right?: number }) => void;
  /** Drawn behind everything: the world itself. */
  world: ReactNode;
  /** Over the world, left of the inspector. */
  children: ReactNode;
  inspector: ReactNode;
}

/**
 * The world is as wide as the window and is never resized: it reaches under the sidebar, and bar, board and inspector
 * are layers over it. The inspector is a panel one can drag, close and open again; where there is no room for it, it is
 * a sheet from below.
 */
export function StageLayout({ desktop, open, onOpenChange, onCover, world, children, inspector, ...panel }: StageLayoutProps) {
  const stage = useRef<HTMLDivElement>(null);
  const ground = useRef<HTMLDivElement>(null);
  const cover = useCallback(
    (next: { left?: number; right?: number }) => {
      // For what the world lays out by CSS; the scene reads the numbers itself. Not on the stage: a changed variable
      // has the styles of everything below it computed again, in every frame of a movement.
      for (const [side, value] of Object.entries(next)) ground.current?.style.setProperty(`--office-${side}`, `${Math.round(value)}px`);
      onCover(next);
    },
    [onCover],
  );
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const observer = new ResizeObserver(() => cover({ left: Math.max(0, window.innerWidth - element.clientWidth) }));
    observer.observe(element);
    return () => observer.disconnect();
  }, [cover]);
  const frame = useMemo(() => ({ onClose: () => onOpenChange(false) }), [onOpenChange]);
  const framed = <FrameProvider value={frame}>{inspector}</FrameProvider>;
  return (
    <div ref={stage} className="relative h-full min-h-0 w-full overflow-hidden">
      {/* Its labels stay below every layer. */}
      <div ref={ground} className="absolute inset-y-0 right-0 isolate w-screen">{world}</div>
      {desktop === false ? (
        <>
          <div className="pointer-events-none absolute inset-0">{children}</div>
          <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side="bottom" showCloseButton={false} className="h-[86dvh] gap-0 overflow-hidden rounded-t-xl p-0">
              <SheetTitle className="sr-only">Inspector</SheetTitle>
              <SheetDescription className="sr-only">Überblick und Details zur Auswahl im Büro</SheetDescription>
              {framed}
            </SheetContent>
          </Sheet>
        </>
      ) : null}
      {desktop ? (
        <SidePanel {...panel} onCover={cover} open={open} onOpenChange={onOpenChange} inspector={framed}>
          {children}
        </SidePanel>
      ) : null}
    </div>
  );
}

type SidePanelProps = Omit<StageLayoutProps, "desktop" | "world">;

function SidePanel({ open, width, onOpenChange, onWidth, onCover, children, inspector }: SidePanelProps) {
  const panel = useRef<PanelHandle>(null);
  const content = useRef<HTMLElement>(null);
  const wanted = useRef(width);
  const before = useRef(open);

  // Only toggling moves: the handle follows the pointer at once, and the first paint stands. Marked on the element and
  // not by a render, so the panels know of the transition before they change.
  useLayoutEffect(() => {
    const handle = panel.current;
    const aside = content.current;
    const group = aside?.closest<HTMLElement>("[data-group]");
    if (!handle || !aside || !group) return;
    const toggled = before.current !== open;
    before.current = open;
    if (toggled) {
      group.dataset.moving = "";
      // It keeps its width while the panel around it comes or goes: nothing in it breaks anew in every frame.
      aside.style.setProperty("min-width", `${wanted.current}px`);
      group.getBoundingClientRect();
    }
    if (open && handle.isCollapsed()) handle.resize(`${wanted.current}px`);
    if (!open && !handle.isCollapsed()) handle.collapse();
    if (!toggled) return;
    const timer = setTimeout(() => {
      delete group.dataset.moving;
      aside.style.removeProperty("min-width");
    }, MOVE_MS + 50);
    return () => clearTimeout(timer);
  }, [open]);
  useEffect(() => () => onCover({ right: 0 }), [onCover]);

  return (
    <ResizablePanelGroup
      orientation="horizontal"
      className="pointer-events-none absolute inset-0 data-moving:*:data-panel:transition-[flex-grow] data-moving:*:data-panel:duration-200 data-moving:*:data-panel:ease-out motion-reduce:*:data-panel:transition-none"
      onLayoutChanged={(layout, { isUserInteraction }) => {
        // The state follows the handle once it is let go; what the state itself changed is no news.
        if (!isUserInteraction) return;
        const size = panel.current?.getSize().inPixels ?? 0;
        if (!layout.inspector) {
          onOpenChange(false);
          return;
        }
        wanted.current = size;
        onWidth(size);
        onOpenChange(true);
      }}
    >
      {/* The library lets panels scroll (inline); nothing here may. */}
      <ResizablePanel id="world" minSize={`${LEAST_WORLD}px`} className="relative overflow-hidden!">
        {children}
      </ResizablePanel>
      {/* No grip of its own: the left edge of the inspector is the handle, as thin as its border, and lights up while
          the pointer is on it or drags it. The line stays off the rounded corners. */}
      <ResizableHandle
        aria-label="Breite des Inspectors"
        className={cn(
          "pointer-events-auto z-20 w-0 bg-transparent after:w-3 before:absolute before:inset-y-6 before:left-0 before:w-0.5 before:rounded-full before:transition-colors hover:before:bg-ring data-[separator=active]:before:bg-ring data-[separator=hover]:before:bg-ring",
          !open && "invisible",
        )}
      />
      <ResizablePanel id="inspector" panelRef={panel} collapsible collapsedSize="0px" minSize={`${SMALLEST}px`} maxSize="62%" className="overflow-hidden!" defaultSize={open ? `${width}px` : "0px"} groupResizeBehavior="preserve-pixel-size" onResize={({ inPixels }) => onCover({ right: inPixels })}>
        <aside ref={content} aria-label="Inspector" inert={!open} className={cn("pointer-events-auto h-full py-3 pr-3 contain-layout transition-[opacity,visibility] duration-200 ease-out motion-reduce:transition-none", !open && "invisible opacity-0")}>
          <div className="h-full overflow-hidden rounded-xl border border-border bg-background shadow-lg">{inspector}</div>
        </aside>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
