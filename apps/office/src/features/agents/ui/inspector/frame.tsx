"use client";

import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { cn } from "@ugur/core";
import { ArrowLeftIcon, ChevronDownIcon, ChevronRightIcon, PanelRightCloseIcon } from "lucide-react";
import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@ugur/ui";

/** What the frame around a view offers: to put the inspector away. */
export interface FrameControls {
  onClose: () => void;
  /** Where the inspector sits: beside the world, or as a drawer from below. */
  edge: "side" | "bottom";
}

const Frame = createContext<FrameControls | null>(null);
export const FrameProvider = Frame.Provider;
/** The frame around the inspector, if there is one: where it sits decides how its menu lies. */
export const useFrame = () => useContext(Frame);

export const textLink = "text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** A row of a list in the inspector that opens something. */
export const rowButton = "flex w-full flex-col gap-0.5 px-3 py-2.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
export const rowList = "flex shrink-0 flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-card";
/** The small heading over a group. */
export const groupTitle = "font-sans text-xs font-medium text-muted-foreground";

interface PanelProps {
  title: string;
  /** Small line above the title: what kind of thing this is. */
  kicker?: string;
  /** Below the title, one line. */
  subtitle?: ReactNode;
  /** In front of the title, e.g. a face. */
  media?: ReactNode;
  /** Back to the overview; missing on the overview itself. */
  onBack?: () => void;
  /** Below the title, still part of the fixed header: state, tabs. */
  header?: ReactNode;
  /** The last line of the header, on its edge. */
  tabs?: ReactNode;
  /** Left of the content, over its whole height: the menu of the view. */
  nav?: ReactNode;
  actions?: ReactNode;
  /** The content brings its own scrolling and spacing (a chat). */
  flush?: boolean;
  children: ReactNode;
}

function HeaderButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** One view of the inspector: a fixed header with the way back, and the content below it. */
export function Panel({ title, kicker, subtitle, media, onBack, header, tabs, nav, actions, flush = false, children }: PanelProps) {
  const frame = useContext(Frame);
  const heading = useRef<HTMLHeadingElement>(null);
  const entered = Boolean(onBack);
  const body = flush ? <div className="min-h-0 min-w-0 flex-1">{children}</div> : <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-4">{children}</div>;

  // A new view takes the focus, so keyboard and screen reader follow the click in the world.
  useEffect(() => {
    if (entered) heading.current?.focus({ preventScroll: true });
  }, [entered, title]);

  return (
    <section aria-label={title} className="flex h-full min-h-0 flex-col">
      <header className={cn("flex shrink-0 flex-col border-b border-border px-3 pt-2.5", tabs ? "gap-1.5" : "gap-3 pb-2.5")}>
        <div className="flex items-center gap-2">
          {onBack ? (
            <HeaderButton label="Zurück zum Überblick" onClick={onBack}>
              <ArrowLeftIcon />
            </HeaderButton>
          ) : null}
          {media}
          <div className={cn("min-w-0 flex-1", !onBack && "pl-1")}>
            {kicker ? <p className="truncate text-xs text-muted-foreground">{kicker}</p> : null}
            <h2 ref={heading} tabIndex={-1} className="line-clamp-3 break-words font-serif text-base leading-tight outline-none">
              {title}
            </h2>
            {subtitle ? <div className="min-w-0 truncate text-xs text-muted-foreground">{subtitle}</div> : null}
          </div>
          <div className="flex shrink-0 items-center">
            {actions}
            {frame ? (
              <HeaderButton label="Inspector ausblenden" onClick={frame.onClose}>
                {frame.edge === "bottom" ? <ChevronDownIcon /> : <PanelRightCloseIcon />}
              </HeaderButton>
            ) : null}
          </div>
        </div>
        {header}
        {tabs}
      </header>
      {nav ? (
        // In the drawer from below the menu is a row under the header, and the content keeps the whole width.
        <div className={cn("flex min-h-0 flex-1", frame?.edge === "bottom" && "flex-col")}>
          {nav}
          {body}
        </div>
      ) : (
        body
      )}
    </section>
  );
}

interface TileProps {
  title: string;
  /** Right of the title: the one number that matters. */
  value?: ReactNode;
  alert?: boolean;
  /** The whole tile opens its view. */
  onOpen: () => void;
  children?: ReactNode;
}

/** A tile of the overview. The title's button covers it; links inside need `relative z-10`. */
export function Tile({ title, value, alert = false, onOpen, children }: TileProps) {
  return (
    <section className={"relative flex flex-col gap-2 rounded-lg border border-border bg-card p-3 transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-accent"}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-sans text-sm font-medium tracking-normal">
          <button type="button" onClick={onOpen} className="text-left outline-none after:absolute after:inset-0 after:rounded-lg">
            {title}
          </button>
        </h3>
        <span className="flex items-center gap-1 font-mono text-sm">
          <span className={cn(alert && "text-destructive")}>{value}</span>
          <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />
        </span>
      </div>
      {children}
    </section>
  );
}
