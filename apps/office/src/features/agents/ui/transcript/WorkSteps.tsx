"use client";

import { useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@ugur/ui";
import { compactTokens, type TranscriptEntry } from "./transcript";
import { summarize } from "./turns";
import { WorkEntry } from "./WorkEntry";

interface WorkStepsProps {
  entries: TranscriptEntry[];
  /** Open from the start: the work of a ticket, which is the point of its conversation. */
  defaultOpen?: boolean;
}

const count = (value: number, one: string, many: string) => `${value.toLocaleString("de-DE")} ${value === 1 ? one : many}`;

/**
 * The way to an answer, folded into one quiet line above it: how many model turns and tools, what it cost. Opened, it is
 * the protocol of that stretch (ADR 0049), step by step. One view for the conversation and for its protocol.
 */
export function WorkSteps({ entries, defaultOpen = false }: WorkStepsProps) {
  const [open, setOpen] = useState(defaultOpen);
  const summary = summarize(entries);
  if (!entries.length) return null;
  const parts = [summary.steps ? count(summary.steps, "Schritt", "Schritte") : null, summary.tools ? count(summary.tools, "Werkzeug", "Werkzeuge") : null, summary.tokens ? `${compactTokens(summary.tokens)} Tokens` : null].filter(Boolean);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-2">
      <CollapsibleTrigger className="group flex w-fit max-w-full items-center gap-1.5 rounded-sm text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none" />
        <span className="truncate">
          Arbeitsschritte
          {parts.length ? <span className="tabular-nums"> · {parts.join(" · ")}</span> : null}
        </span>
        {summary.failed ? <span className="shrink-0 text-destructive">· {count(summary.failed, "Fehler", "Fehler")}</span> : null}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol className="flex flex-col gap-3 border-l border-border pl-3" aria-label="Arbeitsschritte">
          {entries.map((entry, index) => (
            <li key={entry.key}>
              <WorkEntry entry={entry} newest={index === entries.length - 1} />
            </li>
          ))}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}
