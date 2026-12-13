"use client";

import { useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@ugur/core";
import { Button, toast } from "@ugur/ui";
import { eventsBefore, sendMessage, stopThread } from "../../actions";
import { buildTranscript } from "../transcript/transcript";
import { workOfAnswers } from "../transcript/turns";
import { WorkSteps } from "../transcript/WorkSteps";
import type { ModelCatalog, ThreadDetail } from "../../types";
import { ApprovalCard } from "./ApprovalCard";
import { ChatUsage } from "./ChatControls";
import { Composer } from "./Composer";
import { LatestChoice } from "./LatestChoice";
import { MessageList } from "./MessageList";
import { ModelPicker } from "./ModelPicker";
import { unstored, type Pending } from "./pending";
import { ProjectDot } from "../projects/marks";
import { RunActivity } from "./RunActivity";
import { RunFailureNotice } from "./RunFailureNotice";
import { latestRunFailure } from "./runFailure";
import { liveLines, localRunActive, useLiveRun } from "./useLiveRun";
import { ThreadMenu } from "./ThreadMenu";
import { useStickToBottom } from "./useStickToBottom";

/** A page of stored events, as the API returns it; a full page means older ones may exist. */
const EVENT_PAGE = 200;

interface ChatRoomProps {
  detail: ThreadDetail;
  catalog: ModelCatalog;
  liveOrigin: string | null;
  /** Reloads the stored history after a run or a model change: a router refresh on the page, a refetch in a dialog. */
  onRefresh: () => void;
  /** In the inspector: extra controls beside the input. */
  headerActions?: ReactNode;
  /** Puts the conversation away; offered in its menu. */
  onArchive?: () => void;
  archiving?: boolean;
  /** The bar of the frame around it (the chats menu): the conversation's controls go there instead of a header of its own. */
  bar?: HTMLElement | null;
  /** The office sets the scope by navigation: the chat shows it instead of offering a picker. */
  scopeLocked?: boolean;
  /** In the inspector: no title of its own, tighter spacing. */
  compact?: boolean;
  recipient?: string;
}

/** One thread: stored history, the run in progress, open approvals and the composer. */
export function ChatRoom({ detail, catalog, liveOrigin, onRefresh, headerActions, onArchive, archiving, bar, scopeLocked = false, compact = false, recipient }: ChatRoomProps) {
  const { thread, messages, status, approvals, events, projects } = detail;
  const project = (projects ?? []).find((entry) => entry.id === thread.projectId) ?? null;
  const [pending, setPending] = useState<Pending[]>([]);
  const { scroller, stick } = useStickToBottom<HTMLDivElement>();
  const failure = latestRunFailure(events);

  // Work on a ticket is the point of its conversation: there the steps stand open and follow the run (ADR 0049).
  const ticket = Boolean(thread.taskId);
  const [older, setOlder] = useState<{ more: boolean; loading: boolean }>({ more: events.length >= EVENT_PAGE, loading: false });

  const live = useLiveRun({
    threadId: thread.id,
    origin: liveOrigin,
    initialRunning: status.running || localRunActive(events),
    initialApprovals: approvals,
    initialEvents: events,
    onSettled: onRefresh,
  });
  const { run, connected, polling, markRunning, sync, prependEvents, dropApproval } = live;
  const transcript = useMemo(() => buildTranscript(live.events), [live.events]);
  const work = useMemo(() => workOfAnswers(transcript.entries), [transcript.entries]);
  // On a ticket the open steps already show the run; only the text being written comes live beside them.
  const lines = useMemo(() => liveLines(ticket ? { ...run, activity: [] } : run), [run, ticket]);

  // Fresh server data takes over what it holds of the live layer, before anything is painted: the text that streamed in
  // is never there twice, and never gone for a moment. What it does not hold yet (a run that began since) stays.
  useLayoutEffect(() => {
    sync(status.running || localRunActive(events), approvals, events);
    setPending((current) => unstored(current, messages));
  }, [messages, status.running, approvals, events, sync]);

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

  async function send(text: string): Promise<boolean> {
    const sent: Pending = { text, after: messages.length };
    setPending((current) => [...current, sent]);
    stick();
    markRunning();
    const result = await sendMessage(thread.id, text);
    if (!result.ok) {
      setPending((current) => current.filter((item) => item !== sent));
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

  // One thin row: the connection only when it is not there (the office bar says "live" already), what it used, and the menu.
  const controls = (
    <div className="flex shrink-0 items-center gap-0.5">
      {liveOrigin && connected ? null : <span className="px-1.5 text-xs text-muted-foreground">{!liveOrigin ? "API nicht konfiguriert" : polling ? "ohne Live-Verbindung, Stand alle 5 s" : "verbindet …"}</span>}
      <ChatUsage totals={transcript.totals} short />
      <ThreadMenu threadId={thread.id} projectId={thread.projectId} projects={scopeLocked ? [] : (projects ?? [])} busy={run.running} onChanged={onRefresh} onArchive={onArchive} archiving={archiving} />
    </div>
  );

  return (
    <div data-chat-room className="flex h-full min-h-0 flex-col">
      {compact ? null : bar ? createPortal(controls, bar) : (
        <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border/60 pr-2 pl-4">
          <h1 className="min-w-0 flex-1 truncate font-serif text-base leading-none">{thread.title ?? "Neuer Chat"}</h1>
          {controls}
        </header>
      )}

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        <div className={cn("mx-auto flex max-w-3xl flex-col", compact ? "gap-4 px-3 py-3" : "gap-6 px-4 py-5")}>
          {older.more ? (
            <Button type="button" variant="ghost" size="sm" className="self-center text-muted-foreground" disabled={older.loading} onClick={() => void loadOlder()}>
              {older.loading ? "lädt …" : "Ältere Arbeitsschritte laden"}
            </Button>
          ) : null}
          {messages.length === 0 && !pending.length && !work.trailing.length ? (
            <p className="text-sm text-muted-foreground">
              {project
                ? `Schreib dem Agenten einen Auftrag im Projekt ${project.name}. Er liest das Repository, schlägt Änderungen vor und führt Commits oder Pull Requests erst nach deiner Freigabe aus.`
                : "Firmenebene: der Agent plant, recherchiert und liest Repositories mit Angabe des Namens. Geschrieben wird erst, wenn du das Gespräch in einem Projekt öffnest."}
            </p>
          ) : null}
          <MessageList messages={messages} work={work.byAnswer} compact={compact} />
          {/* After the last answer: a run in progress shows itself below; a ticket's coder, or a run that ended without an answer, here. */}
          {work.trailing.length && (ticket || !run.running) ? <WorkSteps entries={work.trailing} defaultOpen={ticket} /> : null}
          <LatestChoice threadId={thread.id} messages={messages} busy={run.running || pending.length > 0} recipient={recipient ?? "Assistent"} onSend={send} onDone={onRefresh} />
          {failure && !run.running && !pending.length ? <RunFailureNotice failure={failure} /> : null}
          <RunActivity pending={pending.map((item) => item.text)} lines={lines} running={run.running} status={run.status} compact={compact} />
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
            {compact && headerActions ? <span className="ml-auto flex shrink-0 items-center">{headerActions}</span> : null}
          </>
        }
        footer={
          compact ? (
            <>
              <ProjectChip id={thread.projectId} name={project?.name ?? thread.projectId} />
              <ChatUsage totals={transcript.totals} className="-mr-1.5 h-6" />
            </>
          ) : undefined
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
