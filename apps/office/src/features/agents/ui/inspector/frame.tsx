"use client";

import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { cn } from "@ugur/core";

const ICON = {
  back: "M10 3 5 8l5 5",
  wider: "M6 4 2 8l4 4M2 8h8M14 3v10",
  narrower: "M6 4l4 4-4 4M2 8h8M14 3v10",
  close: "M4 4l8 8M12 4l-8 8",
} as const;

export function Icon({ name }: { name: keyof typeof ICON }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="size-4 fill-none stroke-current stroke-[1.5]">
      <path d={ICON[name]} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export const iconButton = "inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** What the frame around a view offers: the column its width and visibility, the sheet its close button. */
export type FrameControls = { kind: "column"; wide: boolean; onToggleWide: () => void; onCollapse: () => void } | { kind: "sheet"; onClose: () => void };

const Frame = createContext<FrameControls | null>(null);
export const FrameProvider = Frame.Provider;

export const quietButton =
  "rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const textLink = "text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

interface PanelProps {
  title: string;
  /** Small line above the title: what kind of thing this is. */
  kicker?: string;
  /** Back to the overview; missing on the overview itself. */
  onBack?: () => void;
  /** Below the title, still part of the fixed header: state, tabs. */
  header?: ReactNode;
  actions?: ReactNode;
  /** The content brings its own scrolling and spacing (a chat). */
  flush?: boolean;
  children: ReactNode;
}

/** One view of the inspector: a fixed header with the way back, and the content below it. */
export function Panel({ title, kicker, onBack, header, actions, flush = false, children }: PanelProps) {
  const frame = useContext(Frame);
  const heading = useRef<HTMLHeadingElement>(null);
  const entered = Boolean(onBack);

  // A new view takes the focus, so keyboard and screen reader follow the click in the world.
  useEffect(() => {
    if (entered) heading.current?.focus({ preventScroll: true });
  }, [entered, title]);

  return (
    <section aria-label={title} className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-col gap-3 border-b border-border px-4 py-3">
        <div className="flex items-start gap-2">
          {onBack ? (
            <button type="button" onClick={onBack} aria-label="Zurück zum Überblick" title="Zurück zum Überblick" className={cn(iconButton, "-ml-2")}>
              <Icon name="back" />
            </button>
          ) : null}
          <div className="min-w-0 flex-1">
            {kicker ? <p className="truncate text-xs text-muted-foreground">{kicker}</p> : null}
            <h2 ref={heading} tabIndex={-1} className="break-words font-serif text-xl leading-tight outline-none">
              {title}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {actions}
            {frame?.kind === "sheet" ? (
              <button type="button" onClick={frame.onClose} title="Schließen" className={iconButton}>
                <Icon name="close" />
                <span className="sr-only">Schließen</span>
              </button>
            ) : null}
            {frame?.kind === "column" ? (
              <>
                <button type="button" onClick={frame.onToggleWide} aria-pressed={frame.wide} title={frame.wide ? "Schmaler" : "Breiter"} className={iconButton}>
                  <Icon name={frame.wide ? "narrower" : "wider"} />
                  <span className="sr-only">{frame.wide ? "Schmaler" : "Breiter"}</span>
                </button>
                {onBack ? null : (
                  <button type="button" onClick={frame.onCollapse} title="Ausblenden" className={iconButton}>
                    <Icon name="close" />
                    <span className="sr-only">Überblick ausblenden</span>
                  </button>
                )}
              </>
            ) : null}
          </div>
        </div>
        {header}
      </header>
      {flush ? <div className="min-h-0 flex-1">{children}</div> : <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">{children}</div>}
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
    <section className={cn("relative flex flex-col gap-2 rounded-lg border bg-card p-3 transition-colors focus-within:ring-2 focus-within:ring-ring hover:border-foreground/30", alert ? "border-destructive" : "border-border")}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">
          <button type="button" onClick={onOpen} className="text-left outline-none after:absolute after:inset-0 after:rounded-lg">
            {title}
          </button>
        </h3>
        <span className="flex items-baseline gap-2 font-mono text-sm">
          {value}
          <span aria-hidden className="text-muted-foreground">
            ›
          </span>
        </span>
      </div>
      {children}
    </section>
  );
}
