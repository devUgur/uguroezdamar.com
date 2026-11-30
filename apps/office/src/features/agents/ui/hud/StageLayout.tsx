"use client";

import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { cn } from "@ugur/core";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup, Sheet, SheetContent, SheetDescription, SheetTitle, type PanelHandle } from "@ugur/ui";
import { FrameProvider } from "../inspector/frame";

/** Below this width the inspector is closed, not narrow. */
const SMALLEST = 300;
const LEAST_WORLD = 420;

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
  const cover = useCallback(
    (next: { left?: number; right?: number }) => {
      // For what is laid out by CSS; the scene reads the numbers itself.
      for (const [side, value] of Object.entries(next)) stage.current?.style.setProperty(`--office-${side}`, `${Math.round(value)}px`);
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
  const framed = <FrameProvider value={{ onClose: () => onOpenChange(false) }}>{inspector}</FrameProvider>;
  return (
    <div ref={stage} className="relative h-full min-h-0 w-full overflow-hidden">
      {/* Its labels stay below every layer. */}
      <div className="absolute inset-y-0 right-0 isolate w-screen">{world}</div>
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
  const wanted = useRef(width);

  useEffect(() => {
    const handle = panel.current;
    if (!handle) return;
    if (open && handle.isCollapsed()) handle.resize(`${wanted.current}px`);
    if (!open && !handle.isCollapsed()) handle.collapse();
  }, [open]);
  useEffect(() => () => onCover({ right: 0 }), [onCover]);

  return (
    <ResizablePanelGroup
      orientation="horizontal"
      className="pointer-events-none absolute inset-0"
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
      <ResizablePanel id="world" minSize={`${LEAST_WORLD}px`} className="relative overflow-hidden">
        {children}
      </ResizablePanel>
      <ResizableHandle
        aria-label="Breite des Inspectors"
        className={cn(
          "pointer-events-auto z-20 w-0 bg-transparent after:w-4 after:translate-x-0 before:absolute before:top-1/2 before:left-0 before:h-12 before:w-1.5 before:-translate-y-1/2 before:rounded-full before:bg-foreground/25 before:transition-colors hover:before:bg-foreground/60",
          !open && "invisible",
        )}
      />
      <ResizablePanel id="inspector" panelRef={panel} collapsible collapsedSize="0px" minSize={`${SMALLEST}px`} maxSize="62%" defaultSize={open ? `${width}px` : "0px"} groupResizeBehavior="preserve-pixel-size" onResize={({ inPixels }) => onCover({ right: inPixels })}>
        <aside aria-label="Inspector" inert={!open} className={cn("pointer-events-auto h-full py-3 pr-3 pl-2", !open && "invisible")}>
          <div className="h-full overflow-hidden rounded-xl border border-border bg-background shadow-lg">{inspector}</div>
        </aside>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
