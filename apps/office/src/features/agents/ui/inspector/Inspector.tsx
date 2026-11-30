"use client";

import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@ugur/core";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@ugur/ui";
import { FrameProvider, Icon } from "./frame";
import { useDesktop } from "./useDesktop";

const STORAGE_KEY = "office-inspector";

interface Stored {
  wide: boolean;
  collapsed: boolean;
}

function readStored(): Stored {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Stored>;
    return { wide: value.wide === true, collapsed: value.collapsed === true };
  } catch {
    return { wide: false, collapsed: false };
  }
}

interface InspectorProps {
  /** Something is selected; otherwise the overview shows. */
  selected: boolean;
  /** How many things wait for Ugur, for the collapsed column. */
  waiting: number;
  onClose: () => void;
  overview: ReactNode;
  /** The view of what is selected. */
  children: ReactNode;
}

/**
 * The column beside the world. It always shows what is selected, and the overview when nothing is. Only where there is
 * no room for a column (below lg) the overview follows the world on the page and a selection opens as a sheet.
 */
export function Inspector({ selected, waiting, onClose, overview, children }: InspectorProps) {
  const desktop = useDesktop();
  // The sheet keeps showing its last view while it slides out.
  const [shown, setShown] = useState<ReactNode>(null);
  if (selected && shown !== children) setShown(children);
  const [stored, setStored] = useState<Stored>({ wide: false, collapsed: false });
  useEffect(() => setStored(readStored()), []);

  function store(change: Partial<Stored>) {
    const next = { ...stored, ...change };
    setStored(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* storage may be blocked */
    }
  }

  if (desktop === false) {
    return (
      <>
        <aside aria-label="Überblick" className="rounded-xl border border-border bg-surface">
          {overview}
        </aside>
        <Sheet open={selected} onOpenChange={(open) => !open && onClose()}>
          <SheetContent side="bottom" showCloseButton={false} className="h-[88dvh] gap-0 overflow-hidden rounded-t-xl bg-surface p-0">
            <SheetTitle className="sr-only">Auswahl</SheetTitle>
            <SheetDescription className="sr-only">Details zur Auswahl im Büro</SheetDescription>
            <FrameProvider value={{ kind: "sheet", onClose }}>{shown}</FrameProvider>
          </SheetContent>
        </Sheet>
      </>
    );
  }

  if (desktop && stored.collapsed && !selected) {
    return (
      <aside aria-label="Überblick" className="hidden shrink-0 lg:block">
        <button
          type="button"
          onClick={() => store({ collapsed: false })}
          className="flex h-full w-10 flex-col items-center gap-3 rounded-xl border border-border bg-surface py-4 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name="back" />
          <span className="[writing-mode:vertical-rl]">Überblick</span>
          {waiting ? <span className="rounded-full bg-destructive px-1.5 font-mono text-destructive-foreground">{waiting}</span> : null}
        </button>
      </aside>
    );
  }

  return (
    <aside aria-label={selected ? "Auswahl" : "Überblick"} className={cn("hidden min-h-0 shrink-0 overflow-hidden rounded-xl border border-border bg-surface lg:block", stored.wide ? "lg:w-lg xl:w-2xl" : "lg:w-80 xl:w-96")}>
      {desktop ? (
        <FrameProvider value={{ kind: "column", wide: stored.wide, onToggleWide: () => store({ wide: !stored.wide }), onCollapse: () => store({ collapsed: true }) }}>{selected ? children : overview}</FrameProvider>
      ) : null}
    </aside>
  );
}
