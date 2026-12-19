"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { cn } from "@ugur/core";
import { textLink } from "@/src/ui/parts";
import { loadTaskTimeline } from "../../actions";
import type { TimelineEntry } from "../../types";
import { ThreadLink } from "../chat/ThreadLink";
import { timelineLine } from "./timelineWords";

const when = (ms: number) => new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * The story of one ticket (efficiency plan E13): every change of status, step, run with its cost, verdict, held-back
 * action, commit and pull request in the order they happened. Loaded when opened, and again each time.
 */
export function TaskTimeline({ taskId }: { taskId: string }) {
  const [entries, setEntries] = useState<TimelineEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();

  function load(open: boolean) {
    if (!open) return;
    startLoading(async () => {
      const result = await loadTaskTimeline(taskId);
      if (result.ok) setEntries(result.entries);
      setError(result.ok ? null : result.error);
    });
  }

  return (
    <details className="text-sm" onToggle={(event) => load(event.currentTarget.open)}>
      <summary className="cursor-pointer rounded-sm py-1 text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-2.5">Verlauf des Tickets</summary>
      {error ? <p className="mt-2 text-destructive">{error}</p> : null}
      {!entries && loading ? <p role="status" className="mt-2 text-muted-foreground">lädt …</p> : null}
      {entries?.length === 0 ? <p className="mt-2 text-muted-foreground">Noch nichts aufgezeichnet.</p> : null}
      {entries?.length ? (
        <ol className="mt-2 flex flex-col gap-2.5 border-l border-border pl-3">
          {entries.map((entry, index) => (
            <Entry key={`${entry.kind}:${entry.at}:${index}`} entry={entry} />
          ))}
        </ol>
      ) : null}
    </details>
  );
}

function Entry({ entry }: { entry: TimelineEntry }) {
  const line = timelineLine(entry);
  return (
    <li className="flex flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{when(entry.at)}</span>
      <span className={cn("break-words", line.alert && "text-destructive")}>{line.title}</span>
      {line.detail ? <span className="line-clamp-3 break-words text-xs text-muted-foreground">{line.detail}</span> : null}
      {entry.kind === "run" ? (
        <Link href={`/settings/usage/runs/${entry.runId}`} prefetch={false} className={cn("self-start text-xs", textLink)}>
          Lauf im Einzelnen
        </Link>
      ) : null}
      {entry.kind === "step" ? (
        <ThreadLink threadId={entry.threadId} className={cn("self-start text-xs", textLink)}>
          Gespräch des Schritts
        </ThreadLink>
      ) : null}
      {entry.kind === "link" && entry.url ? (
        <a href={entry.url} target="_blank" rel="noreferrer" className={cn("self-start text-xs", textLink)}>
          Auf GitHub ansehen
        </a>
      ) : null}
    </li>
  );
}
