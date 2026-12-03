"use client";

import type { ReactNode } from "react";
import { cn } from "@ugur/core";
import { BellIcon, PanelRightCloseIcon, PanelRightOpenIcon, FolderGit2Icon, MessagesSquareIcon, SquareKanbanIcon, type LucideIcon } from "lucide-react";
import { Button, Separator, SidebarTrigger, Tooltip, TooltipContent, TooltipTrigger } from "@ugur/ui";
import type { WindowId } from "../office/desk";
import type { DockEntry } from "../office/useDesk";

/** Whether the office hears from the API, in a word and a longer line. */
export interface LiveStatus {
  tone: "live" | "quiet" | "error";
  label: string;
}

interface TopBarProps {
  /** Where one is, and the menu to go elsewhere. */
  scope: ReactNode;
  live: LiveStatus;
  /** How many things wait for Ugur. */
  waiting: number;
  /** The windows of the office, as a dock: which are open, which wait, which lies in front. */
  windows: Record<WindowId, DockEntry>;
  inspectorOpen: boolean;
  onWindow: (id: WindowId) => void;
  onInspector: () => void;
  onWaiting: () => void;
  /** Team, rooms and view. */
  children: ReactNode;
}

/** What opens over the world. */
const VIEWS: { value: WindowId; label: string; icon: LucideIcon }[] = [
  { value: "projects", label: "Projekte", icon: FolderGit2Icon },
  { value: "board", label: "Tafel", icon: SquareKanbanIcon },
  { value: "chats", label: "Chats", icon: MessagesSquareIcon },
];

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
export function TopBar({ scope, live, waiting, windows, inspectorOpen, onWindow, onInspector, onWaiting, children }: TopBarProps) {
  return (
    <header className="@container pointer-events-auto flex h-(--stage-bar) min-w-0 items-center gap-1 rounded-xl border border-border bg-background/95 px-1.5 shadow-sm">
      <Hint label="Seitenleiste (Strg B)">
        <SidebarTrigger />
      </Hint>
      <Separator orientation="vertical" className="data-[orientation=vertical]:h-5" />
      <h1 className="flex min-w-0 shrink">{scope}</h1>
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
        {VIEWS.map(({ value, label, icon: Icon }) => {
          const { state, front } = windows[value];
          const ahead = state === "open" && front;
          const name = state === "minimized" ? `${label} (minimiert)` : label;
          return (
            // Minimized windows fly into their button and come back out of it (ui/window/motion.ts).
            <Button key={value} type="button" data-window-dock={value} variant={ahead ? "primary" : "ghost"} size="sm" aria-label={name} title={name} aria-pressed={state === "open"} onClick={() => onWindow(value)} className="relative">
              <Icon />
              <span className="hidden @3xl:inline">{label}</span>
              {/* Open behind another one, or waiting in the bar: a dot, as in a dock. */}
              {state !== "closed" && !ahead ? <span aria-hidden className={cn("absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full", state === "open" ? "bg-foreground" : "bg-muted-foreground")} /> : null}
            </Button>
          );
        })}
        <Hint label={inspectorOpen ? "Inspector ausblenden" : "Inspector einblenden"}>
          <Button type="button" variant="ghost" size="icon-sm" aria-pressed={inspectorOpen} aria-label="Inspector" onClick={onInspector}>
            {inspectorOpen ? <PanelRightCloseIcon /> : <PanelRightOpenIcon />}
          </Button>
        </Hint>
      </div>
    </header>
  );
}
