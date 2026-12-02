"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@ugur/core";
import { toast, ToggleGroup, ToggleGroupItem } from "@ugur/ui";
import { eventsBefore, sendMessage, stopThread } from "../../actions";
import { RunTranscript } from "../transcript/RunTranscript";
import { TokenMeter } from "../transcript/TokenMeter";
import { buildTranscript } from "../transcript/transcript";
import type { ModelCatalog, ThreadDetail } from "../../types";
import { ApprovalCard } from "./ApprovalCard";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { ModelPicker } from "./ModelPicker";
import { ProjectDot } from "../projects/marks";
import { ProjectPicker } from "./ProjectPicker";
import { RunActivity } from "./RunActivity";
import { RunFailureNotice } from "./RunFailureNotice";
import { latestRunFailure } from "./runFailure";
import { localRunActive, useLiveRun } from "./useLiveRun";

/** A page of stored events, as the API returns it; a full page means older ones may exist. */
const EVENT_PAGE = 200;
type View = "chat" | "log";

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

  // Work on a ticket is best followed step by step; a conversation reads best as a chat (ADR 0049).
  const [view, setView] = useState<View>(thread.taskId ? "log" : "chat");
  const [older, setOlder] = useState<{ more: boolean; loading: boolean }>({ more: events.length >= EVENT_PAGE, loading: false });

  const live = useLiveRun({
    threadId: thread.id,
    origin: liveOrigin,
    initialRunning: status.running || localRunActive(events),
    initialApprovals: approvals,
    initialEvents: events,
    onSettled: onRefresh,
  });
  const { run, connected, markRunning, reset, replaceEvents, prependEvents, dropApproval } = live;
  const transcript = useMemo(() => buildTranscript(live.events), [live.events]);

  // Fresh server data replaces the live layer: the stored history now holds what streamed in.
  useEffect(() => {
    reset(status.running || localRunActive(events), approvals);
    replaceEvents(events);
    setPending([]);
  }, [messages, status.running, approvals, events, reset, replaceEvents]);

  async function loadOlder() {
    const first = live.events[0]?.id;
    if (!first) return;
    setOlder({ more: true, loading: true });
    try {
      const page = await eventsBefore(thread.id, first);
      prependEvents(page);
      setOlder({ more: page.length >= EVENT_PAGE, loading: false });
    } catch {
      toast.error("Ältere Schritte konnten nicht geladen werden.");
      setOlder({ more: true, loading: false });
    }
  }

  useEffect(() => {
    // Only this list scrolls; scrollIntoView would also move the page or the inspector around it.
    const list = scroller.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, pending, run.streaming, run.activity.length, run.approvals.length, transcript.entries.length, view]);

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
      {compact ? null : (
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2 sm:px-6">
        <h1 className="min-w-0 basis-full truncate font-serif text-lg sm:flex-1 sm:basis-auto">{thread.title ?? "Neuer Chat"}</h1>
        <span className="text-xs text-muted-foreground" title="Live-Verbindung zur Agenten-API">
          {liveOrigin ? (connected ? "live" : "verbindet …") : "API nicht konfiguriert"}
        </span>
        <ViewToggle view={view} onChange={setView} />
        <TokenMeter totals={transcript.totals} />
        {scopeLocked ? (
          <ProjectChip id={thread.projectId} name={project?.name ?? thread.projectId} />
        ) : (
          <ProjectPicker threadId={thread.id} value={thread.projectId} projects={projects ?? []} disabled={run.running} onChanged={onRefresh} />
        )}
        {headerActions}
      </header>
      )}

      {compact ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5">
          <ViewToggle view={view} onChange={setView} />
          <ProjectChip id={thread.projectId} name={project?.name ?? thread.projectId} />
          <TokenMeter totals={transcript.totals} className="ml-auto" />
        </div>
      ) : null}

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        <div className={cn("mx-auto flex max-w-3xl flex-col gap-6", compact ? "gap-4 px-3 py-3" : "px-4 py-6 sm:px-6 sm:py-8")}>
          {messages.length === 0 && !pending.length ? (
            <p className="text-sm text-muted-foreground">
              {project
                ? `Schreib dem Agenten einen Auftrag im Projekt ${project.name}. Er liest das Repository, schlägt Änderungen vor und führt Commits oder Pull Requests erst nach deiner Freigabe aus.`
                : "Firmenebene: der Agent plant, recherchiert und liest Repositories mit Angabe des Namens. Geschrieben wird erst, wenn du das Gespräch in einem Projekt öffnest."}
            </p>
          ) : null}
          {view === "log" ? (
            <RunTranscript
              entries={transcript.entries}
              streaming={run.streaming}
              running={run.running}
              status={run.status}
              onLoadOlder={older.more ? () => void loadOlder() : undefined}
              loadingOlder={older.loading}
            />
          ) : (
            <>
              <MessageList messages={messages} compact={compact} />
              {failure && !run.running && !pending.length ? <RunFailureNotice failure={failure} /> : null}
              <RunActivity pending={pending} activity={run.activity} streaming={run.streaming} running={run.running} status={run.status} />
            </>
          )}
          {run.approvals.map((approval) => (
            <ApprovalCard key={approval.id} approval={approval} onDecided={dropApproval} />
          ))}
        </div>
      </div>

      <Composer
        running={run.running}
        recipient={recipient}
        tools={
          <>
            <ModelPicker
              threadId={thread.id}
              value={thread.model}
              catalog={catalog}
              privateContent={status.private === true || project?.modelPolicy === "strict"}
              defaultAlias={catalog.agentAliases[thread.agentId] ?? "Standard"}
              onChanged={onRefresh}
            />
            {compact ? (
              <>
                <span className="min-w-0 truncate px-1 text-xs text-muted-foreground" title={project?.repo ? `Repository ${project.repo}` : "Kein Repository: lesen mit Angabe des Namens, schreiben nur im Projekt"}>
                  {project?.name ?? "Firma"}
                </span>
                <span className="ml-auto flex shrink-0 items-center">{headerActions}</span>
              </>
            ) : null}
          </>
        }
        onSend={send} onStop={() => void stop()} />
    </div>
  );
}

/** The project a conversation belongs to, always in sight: without it nobody knows later what was talked about. */
function ProjectChip({ id, name }: { id: string | null; name: string | null }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" title={id ? "Projekt dieses Gesprächs" : "Firmenebene: kein Projekt, kein Repository"}>
      <ProjectDot id={id} className="size-2" />
      <span className="truncate">{id ? (name ?? id) : "Firma, ohne Projekt"}</span>
    </span>
  );
}

/** Chat or protocol (ADR 0049): the same thread as a conversation or as every step of its runs. */
function ViewToggle({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  return (
    <ToggleGroup type="single" variant="outline" size="sm" value={view} onValueChange={(value) => value && onChange(value === "log" ? "log" : "chat")} aria-label="Ansicht">
      <ToggleGroupItem value="chat">Chat</ToggleGroupItem>
      <ToggleGroupItem value="log">Protokoll</ToggleGroupItem>
    </ToggleGroup>
  );
}
