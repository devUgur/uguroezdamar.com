"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@ugur/core";
import { toast } from "@ugur/ui";
import { sendMessage, stopThread } from "../../actions";
import type { ModelCatalog, ThreadDetail } from "../../types";
import { ApprovalCard } from "./ApprovalCard";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { ModelPicker } from "./ModelPicker";
import { ProjectPicker } from "./ProjectPicker";
import { ScopeChip } from "./ScopeChip";
import { RunActivity } from "./RunActivity";
import { RunFailureNotice } from "./RunFailureNotice";
import { latestRunFailure } from "./runFailure";
import { useLiveRun } from "./useLiveRun";

interface ChatRoomProps {
  detail: ThreadDetail;
  catalog: ModelCatalog;
  liveOrigin: string | null;
  /** Reloads the stored history after a run or a model change: a router refresh on the page, a refetch in a dialog. */
  onRefresh: () => void;
  /** Extra controls in the header, e.g. archiving on the chat page. */
  headerActions?: ReactNode;
  /** The office sets the scope by navigation: the chat shows it instead of offering a picker. */
  scopeLocked?: boolean;
  /** In the inspector: no title of its own, tighter spacing. */
  compact?: boolean;
  recipient?: string;
}

/** One thread: stored history, the run in progress, open approvals and the composer. */
export function ChatRoom({ detail, catalog, liveOrigin, onRefresh, headerActions, scopeLocked = false, compact = false, recipient }: ChatRoomProps) {
  const { thread, messages, status, approvals, events, projects } = detail;
  const project = (projects ?? []).find((entry) => entry.id === thread.projectId) ?? null;
  const [pending, setPending] = useState<string[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const failure = latestRunFailure(events);

  const { run, connected, markRunning, reset, dropApproval } = useLiveRun({
    threadId: thread.id,
    origin: liveOrigin,
    initialRunning: status.running,
    initialApprovals: approvals,
    lastEventId: events.at(-1)?.id ?? 0,
    onSettled: onRefresh,
  });

  // Fresh server data replaces the live layer: the stored history now holds what streamed in.
  useEffect(() => {
    reset(status.running, approvals);
    setPending([]);
  }, [messages, status.running, approvals, reset]);

  useEffect(() => {
    // Only this list scrolls; scrollIntoView would also move the page or the inspector around it.
    const list = scroller.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, pending, run.streaming, run.activity.length, run.approvals.length]);

  async function send(text: string): Promise<boolean> {
    setPending((current) => [...current, text]);
    markRunning();
    const result = await sendMessage(thread.id, text);
    if (!result.ok) {
      setPending((current) => current.filter((item) => item !== text));
      toast.error(result.error ?? "Nachricht konnte nicht gesendet werden.");
      return false;
    }
    if (result.message) toast.message(result.message);
    return true;
  }

  async function stop() {
    const result = await stopThread(thread.id);
    if (!result.ok) toast.error(result.error ?? "Stoppen fehlgeschlagen.");
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className={cn("flex shrink-0 flex-wrap items-center border-b border-border", compact ? "gap-x-2 gap-y-1 px-4 py-2" : "gap-x-3 gap-y-2 px-4 py-2 sm:px-6")}>
        {compact ? <h3 className="min-w-0 basis-full truncate font-sans text-xs text-muted-foreground">{thread.title ?? "Neues Gespräch"}</h3> : <h1 className="min-w-0 basis-full truncate font-serif text-lg sm:flex-1 sm:basis-auto">{thread.title ?? "Neuer Chat"}</h1>}
        <span className="text-xs text-muted-foreground" title="Live-Verbindung zur Agenten-API">
          {liveOrigin ? (connected ? "live" : "verbindet …") : "API nicht konfiguriert"}
        </span>
        {scopeLocked ? (
          <ScopeChip project={project} />
        ) : (
          <ProjectPicker threadId={thread.id} value={thread.projectId} projects={projects ?? []} disabled={run.running} onChanged={onRefresh} />
        )}
        <ModelPicker
          threadId={thread.id}
          value={thread.model}
          catalog={catalog}
          privateContent={status.private === true || project?.modelPolicy === "strict"}
          defaultAlias={catalog.agentAliases[thread.agentId] ?? "Standard"}
          onChanged={onRefresh}
        />
        {headerActions}
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        <div className={cn("mx-auto flex max-w-3xl flex-col gap-6", compact ? "px-4 py-4" : "px-4 py-6 sm:px-6 sm:py-8")}>
          {messages.length === 0 && !pending.length ? (
            <p className="text-sm text-muted-foreground">
              {project
                ? `Schreib dem Agenten einen Auftrag im Projekt ${project.name}. Er liest das Repository, schlägt Änderungen vor und führt Commits oder Pull Requests erst nach deiner Freigabe aus.`
                : "Firmenebene: der Agent plant, recherchiert und liest Repositories mit Angabe des Namens. Geschrieben wird erst, wenn du das Gespräch in einem Projekt öffnest."}
            </p>
          ) : null}
          <MessageList messages={messages} />
          {failure && !run.running && !pending.length ? <RunFailureNotice failure={failure} /> : null}
          <RunActivity pending={pending} activity={run.activity} streaming={run.streaming} running={run.running} status={run.status} />
          {run.approvals.map((approval) => (
            <ApprovalCard key={approval.id} approval={approval} onDecided={dropApproval} />
          ))}
        </div>
      </div>

      <Composer running={run.running} recipient={recipient} onSend={send} onStop={() => void stop()} />
    </div>
  );
}
