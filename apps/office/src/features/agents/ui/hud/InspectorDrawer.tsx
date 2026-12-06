"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@ugur/core";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@ugur/ui";
import { holdWhilePressed } from "../world/hold";

/** Half the screen: the world stays to be seen and touched above it. */
const LOW = 0.55;
const HIGH = 1;
const SNAPS = [LOW, HIGH];

interface InspectorDrawerProps {
  /** The stage: the drawer lies in it and is centred in it, not in the window with the office's sidebar. */
  container: HTMLElement | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}

/**
 * The inspector where there is no room beside the world: a card from below that one drags between half and almost the
 * whole height, and down to put it away. At half height the world above it stays usable; only the full height dims it.
 */
export function InspectorDrawer({ container, open, onOpenChange, children }: InspectorDrawerProps) {
  const [snap, setSnap] = useState<number | string | null>(LOW);
  const low = snap !== HIGH;
  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        // Every time it comes, it comes to half height.
        if (next) setSnap(LOW);
        onOpenChange(next);
      }}
      snapPoints={SNAPS}
      activeSnapPoint={snap}
      setActiveSnapPoint={setSnap}
      fadeFromIndex={1}
      modal={false}
      container={container}
    >
      {/* Pressed on its grip, the world above stands still until the finger lets go: the drawer follows it alone. */}
      <DrawerContent
        aria-label="Inspector"
        onPointerDown={() => holdWhilePressed("drawer")}
        className="absolute h-[calc(92dvh-var(--stage-edge))] gap-1 overflow-hidden border border-border shadow-lg data-[vaul-drawer-direction=bottom]:inset-x-(--stage-edge) data-[vaul-drawer-direction=bottom]:bottom-(--stage-edge) data-[vaul-drawer-direction=bottom]:mx-auto data-[vaul-drawer-direction=bottom]:mt-0 data-[vaul-drawer-direction=bottom]:max-h-none data-[vaul-drawer-direction=bottom]:max-w-2xl data-[vaul-drawer-direction=bottom]:rounded-2xl data-[vaul-drawer-direction=bottom]:border"
      >
        <DrawerTitle className="sr-only">Inspector</DrawerTitle>
        <DrawerDescription className="sr-only">Überblick und Details zur Auswahl im Büro. Nach oben ziehen für mehr, nach unten zum Schließen.</DrawerDescription>
        {/*
         * Only as high as what shows of it: at half height the end of a chat, its composer, stays in sight.
         * The drawer is dragged by its grip, not by its text: vaul captures the pointer on every press inside it, and a
         * captured pointer selects nothing; and with a mouse vaul's own style makes the whole drawer unselectable. Its text
         * can be selected and copied again.
         */}
        <div
          onPointerDown={(event) => event.stopPropagation()}
          className={cn("min-h-0 select-text transition-[height] duration-300 ease-out motion-reduce:transition-none", low ? "h-[calc(47dvh-2.5rem)]" : "flex-1")}
        >
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
