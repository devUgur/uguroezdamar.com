"use client";

import { useState, type ReactNode } from "react";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@ugur/ui";

interface FoldoutProps {
  /** The line that is always there. */
  summary: ReactNode;
  defaultOpen?: boolean;
  /** Called the first time it opens, e.g. to load what is inside. */
  onFirstOpen?: () => void;
  className?: string;
  children: ReactNode;
}

/** One row of a list that opens in place. Its content exists only while it is open. */
export function Foldout({ summary, defaultOpen = false, onFirstOpen, className, children }: FoldoutProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [opened, setOpened] = useState(defaultOpen);
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next && !opened) {
          setOpened(true);
          onFirstOpen?.();
        }
      }}
      className={className}
    >
      <CollapsibleTrigger className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="min-w-0 flex-1">{summary}</span>
        <ChevronRightIcon aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-90")} />
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t border-border/60 bg-background/30 p-4">{children}</CollapsibleContent>
    </Collapsible>
  );
}
