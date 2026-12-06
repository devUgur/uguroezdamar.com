"use client";

import { useState } from "react";
import { cn } from "@ugur/core";
import { ArrowRightIcon, ListChecksIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import type { AgentSummary } from "../../types";
import { KIND_ICON, KIND_LABEL } from "../chat/threadKind";
import { AgentAvatar } from "../hud/AgentAvatar";
import { whenText } from "../inspector/agentThreads";
import { ProjectDot, useProjectNames } from "../projects/marks";
import { RunTranscript } from "../transcript/RunTranscript";
import { TokenMeter } from "../transcript/TokenMeter";
import type { StreamRun } from "./runs";

/** The end of a run says where it stands; the rest is one click away. */
const SHOWN_ENTRIES = 40;
const STATE: Record<StreamRun["activity"], { label: string; dot: string | null }> = {
  idle: { label: "beendet", dot: null },
  working: { label: "läuft", dot: "bg-room-dev motion-safe:animate-pulse" },
  waiting: { label: "wartet auf dich", dot: "bg-room-planning" },
  error: { label: "Fehler", dot: "bg-destructive" },
};

interface RunCardProps {
  run: StreamRun;
  /** Whose run it is; the face is shown where the history is more than one person's. */
  person: AgentSummary | undefined;
  showPerson: boolean;
  /** On the company level every run says its project. */
  showProject: boolean;
  /** Text the agent is writing in it right now. */
  streaming: string;
  /** The choice of its newest answer is still to be made. */
  choiceOpen: boolean;
  open: boolean;
  now: number | null;
  onOpen: (run: StreamRun) => void;
}

/**
 * One conversation in the history: what it is about, where and how it came about, how it stands, and its newest answer
 * in a line. Its steps unfold on request. It is read and answered in the conversation, not here: a choice that waits
 * points there.
 */
export function RunCard({ run, person, showPerson, showProject, streaming, choiceOpen, open, now, onOpen }: RunCardProps) {
  // What is closed is not drawn: a long history stays light.
  const [shown, setShown] = useState(open);
  const names = useProjectNames();
  const working = run.activity === "working" || streaming !== "";
  const state = STATE[working ? "working" : run.activity];
  const KindIcon = KIND_ICON[run.kind];
  const meta = [
    showPerson ? (person?.name ?? run.agentId) : null,
    KIND_LABEL[run.kind],
    state.label,
    now === null ? null : whenText(Math.round(run.lastAt / 1000), now),
  ].filter(Boolean);

  return (
    <article className="border-b border-border">
      <details open={shown} onToggle={(event) => setShown(event.currentTarget.open)}>
        <summary className="flex cursor-pointer list-none items-start gap-2.5 px-3 py-2.5 hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          {showPerson && person ? (
            <AgentAvatar agent={person} activity={working ? "working" : run.activity} size="sm" />
          ) : (
            <span className="relative mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <KindIcon aria-hidden className="size-3.5" />
              {state.dot ? <span aria-hidden className={cn("absolute -top-0.5 -right-0.5 size-2 rounded-full ring-2 ring-background", state.dot)} /> : null}
            </span>
          )}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-sm font-medium leading-snug">{run.title}</span>
            {showProject ? (
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-foreground/80">
                <ProjectDot id={run.projectId} className="size-2" />
                <span className="truncate">{run.projectId ? (names[run.projectId] ?? run.projectId) : "Firma, ohne Projekt"}</span>
              </span>
            ) : null}
            <span className={cn("truncate text-xs text-muted-foreground", (run.activity === "waiting" || run.activity === "error") && "text-destructive")}>{meta.join(" · ")}</span>
            {!shown && run.summary ? <span className="line-clamp-2 text-xs text-muted-foreground/90">{run.summary}</span> : null}
          </span>
          <TokenMeter totals={run.totals} className="mt-0.5 shrink-0" />
        </summary>
        {shown ? (
          <div className="flex flex-col gap-3 px-3 pb-3">
            {run.entries.length > SHOWN_ENTRIES ? <p className="text-xs text-muted-foreground">Die letzten {SHOWN_ENTRIES} Einträge.</p> : null}
            <RunTranscript entries={run.entries.slice(-SHOWN_ENTRIES)} streaming={streaming} running={working} status="" />
          </div>
        ) : null}
      </details>
      {choiceOpen && run.choice && !working ? (
        <div className="px-3 pb-3">
          <button
            type="button"
            onClick={() => onOpen(run)}
            className="flex w-full items-center gap-2.5 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-left text-xs transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ListChecksIcon aria-hidden className="size-4 shrink-0 text-primary" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{run.choice.question}</span>
              <span className="text-muted-foreground">Wartet auf deine Wahl, im Gespräch</span>
            </span>
            <ArrowRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        </div>
      ) : shown ? (
        <div className="px-3 pb-3">
          <Button type="button" variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={() => onOpen(run)}>
            Im Gespräch öffnen
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
        </div>
      ) : null}
    </article>
  );
}
