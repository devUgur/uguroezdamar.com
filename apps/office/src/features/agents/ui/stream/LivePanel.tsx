"use client";

import { memo, useEffect, useMemo, useRef } from "react";
import { cn } from "@ugur/core";
import { Maximize2Icon, XIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import type { AgentSummary, OfficeTask, Seat } from "../../types";
import { plain, tail } from "../bubbles/bubbles";
import { useNow } from "../board/useNow";
import { ACTIVITY_LABEL, type AgentLiveState } from "../office/agentState";
import { useProjectNames } from "../projects/marks";
import { TokenMeter } from "../transcript/TokenMeter";
import { STREAM_PACE } from "../typing/reveal";
import { useReveal } from "../typing/useReveal";
import type { TranscriptEntry } from "../transcript/transcript";
import { runsOf } from "./runs";
import { useActivity } from "./useActivity";

interface LivePanelProps {
  /** Who is selected: an agent, or the developer of one seat. */
  person: AgentSummary;
  seat: Seat | null;
  state: AgentLiveState | undefined;
  tasks: OfficeTask[];
  /** The whole history in the inspector. */
  onOpen: () => void;
  onHide: () => void;
}

const LINES = 12;
const NO_THREADS = new Map();

/** The run of whoever is selected, over the input: what is said, which tool runs, the tokens; the newest at the bottom. */
export const LivePanel = memo(function LivePanel({ person, seat, state, tasks, onOpen, onHide }: LivePanelProps) {
  const { events, writing, status } = useActivity(seat ? { seatId: seat.id, personId: person.id } : { agentId: person.id });
  const now = useNow(true, 60_000);
  const run = useMemo(() => runsOf(events, { tasks, threads: NO_THREADS }, now ?? 0)[0], [events, tasks, now]);
  const names = useProjectNames();
  const lines = run ? run.entries.filter((entry) => entry.kind !== "step").slice(-LINES) : [];
  const streaming = run ? (writing[run.threadId] ?? "") : "";
  // Text arrives in bursts of a second; it is written out evenly.
  const written = useReveal(streaming, STREAM_PACE);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [lines.length, written]);

  const activity = state?.activity ?? "idle";
  return (
    <section aria-label={`Stream von ${person.name}`} className="pointer-events-auto flex flex-col overflow-hidden rounded-2xl border border-border bg-background/95 shadow-lg backdrop-blur-sm">
      <header className="flex items-center gap-2 border-b border-border py-1 pr-1 pl-3 text-xs">
        <span aria-hidden className={cn("size-2 shrink-0 rounded-full bg-muted-foreground/40", activity === "working" && "bg-primary motion-safe:animate-pulse", (activity === "waiting" || activity === "error") && "bg-destructive")} />
        <span className="shrink-0 font-medium">{person.name}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {ACTIVITY_LABEL[activity]}
          {run ? ` · ${run.title} · ${run.projectId ? (names[run.projectId] ?? run.projectId) : "Firma"}` : ""}
        </span>
        {run ? <TokenMeter totals={run.totals} className="hidden shrink-0 sm:inline" /> : null}
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Ganzen Verlauf öffnen" title="Ganzen Verlauf öffnen" onClick={onOpen}>
          <Maximize2Icon />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Stream ausblenden" title="Stream ausblenden (wieder unter Ansicht)" onClick={onHide}>
          <XIcon />
        </Button>
      </header>
      <div ref={list} className="flex max-h-44 flex-col gap-1.5 overflow-y-auto *:shrink-0 px-3 py-2 text-xs leading-snug">
        {lines.map((entry) => (
          <Line key={entry.key} entry={entry} />
        ))}
        {streaming ? (
          <p className="break-words">
            {tail(streaming.slice(0, written), 600)}
            <span className="ml-0.5 inline-block h-3 w-1 translate-y-0.5 bg-current motion-safe:animate-pulse" />
          </p>
        ) : null}
        {lines.length || streaming ? null : <p className="text-muted-foreground">{status === "loading" ? "Verlauf wird geladen …" : status === "failed" ? "Der Verlauf konnte nicht geladen werden." : "Noch nichts passiert."}</p>}
      </div>
    </section>
  );
});

function Line({ entry }: { entry: TranscriptEntry }) {
  switch (entry.kind) {
    case "user":
      return <p className="line-clamp-2 break-words text-muted-foreground">Auftrag: {entry.text}</p>;
    case "text":
      return <p className="line-clamp-4 break-words">{plain(entry.text)}</p>;
    case "thinking":
      return <p className="line-clamp-2 break-words text-muted-foreground italic">{entry.text}</p>;
    case "tool":
      return (
        <p className={cn("truncate font-mono text-muted-foreground", entry.state === "failed" && "text-destructive")}>
          {entry.state === "running" ? "…" : entry.state === "failed" ? "✗" : entry.state === "approval" ? "⏸" : "✓"} {entry.tool} {entry.args}
        </p>
      );
    case "note":
      return <p className={cn("line-clamp-2", entry.tone === "error" ? "text-destructive" : "text-muted-foreground")}>{entry.text}</p>;
    default:
      return null;
  }
}
