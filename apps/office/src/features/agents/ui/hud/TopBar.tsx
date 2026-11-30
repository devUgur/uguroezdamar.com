"use client";

import type { ReactNode } from "react";
import { cn } from "@ugur/core";
import { BellIcon, PanelRightCloseIcon, PanelRightOpenIcon, SquareKanbanIcon } from "lucide-react";
import { Button, Separator, SidebarTrigger, Tooltip, TooltipContent, TooltipTrigger } from "@ugur/ui";

/** Whether the office hears from the API, in a word and a longer line. */
export interface LiveStatus {
  tone: "live" | "quiet" | "error";
  label: string;
}

interface TopBarProps {
  title: string;
  subtitle: string;
  live: LiveStatus;
  /** How many things wait for Ugur. */
  waiting: number;
  boardOpen: boolean;
  inspectorOpen: boolean;
  onBoard: () => void;
  onInspector: () => void;
  onWaiting: () => void;
  /** Team, rooms and view. */
  children: ReactNode;
}

const TONE: Record<LiveStatus["tone"], string> = { live: "bg-room-qa", quiet: "bg-muted-foreground", error: "bg-destructive" };

function Hint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** The one bar of the office, over the world: where one is, whom and what to look at, and what waits. What it names depends on its own width, not on that of the window. */
export function TopBar({ title, subtitle, live, waiting, boardOpen, inspectorOpen, onBoard, onInspector, onWaiting, children }: TopBarProps) {
  return (
    <header className="@container pointer-events-auto flex h-11 min-w-0 items-center gap-1 rounded-xl border border-border bg-background/95 px-1.5 shadow-sm">
      <Hint label="Seitenleiste (Strg B)">
        <SidebarTrigger />
      </Hint>
      <Separator orientation="vertical" className="data-[orientation=vertical]:h-5" />
      <Hint label={subtitle}>
        <h1 className="hidden min-w-12 shrink truncate px-1.5 font-serif text-base @md:block">{title}</h1>
      </Hint>
      <Separator orientation="vertical" className="hidden data-[orientation=vertical]:h-5 @md:block" />
      <nav aria-label="Büro" className="flex shrink-0 items-center">
        {children}
      </nav>

      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        <Hint label={live.label}>
          <span role="status" aria-live="polite" className="hidden items-center px-2 @sm:inline-flex">
            <span aria-hidden className={cn("size-2 rounded-full", TONE[live.tone])} />
            <span className="sr-only">{live.label}</span>
          </span>
        </Hint>
        <Hint label={waiting ? `${waiting} warten auf dich` : "Nichts wartet auf dich"}>
          <Button type="button" variant="ghost" size="sm" onClick={onWaiting} aria-label={waiting ? `${waiting} warten auf dich` : "Nichts wartet auf dich"} className={cn(waiting > 0 && "text-destructive")}>
            <BellIcon />
            {waiting ? <span className="font-mono text-xs">{waiting}</span> : null}
          </Button>
        </Hint>
        <Button type="button" variant={boardOpen ? "primary" : "ghost"} size="sm" aria-label="Tafel" aria-pressed={boardOpen} onClick={onBoard}>
          <SquareKanbanIcon />
          <span className="hidden @2xl:inline">Tafel</span>
        </Button>
        <Hint label={inspectorOpen ? "Inspector ausblenden" : "Inspector einblenden"}>
          <Button type="button" variant="ghost" size="icon-sm" aria-pressed={inspectorOpen} aria-label="Inspector" onClick={onInspector}>
            {inspectorOpen ? <PanelRightCloseIcon /> : <PanelRightOpenIcon />}
          </Button>
        </Hint>
      </div>
    </header>
  );
}
