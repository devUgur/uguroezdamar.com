"use client";

import { memo, useCallback, useEffect, useRef, useState, useTransition } from "react";
import { cn } from "@ugur/core";
import { ArrowLeftIcon } from "lucide-react";
import { Button, Empty, EmptyDescription, EmptyHeader, EmptyTitle, StageDialog, toast, useIsMobile } from "@ugur/ui";
import { menuFrame } from "@/src/ui/menuFrame";
import { selectField } from "@/src/ui/parts";
import { useProjectNames } from "../projects/marks";
import { loadThreads, startThread } from "../../actions";
import type { ChatView, OfficeScope, Thread } from "../../types";
import { Conversation } from "./Conversation";
import { ThreadList } from "./ThreadList";

/** The filter's two values that are no project id. */
const ALL = "*";
const NONE = "-";

interface ChatsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stage beside the inspector. */
  container: HTMLElement | null;
  title: string;
  scope: OfficeScope;
  /** The conversation of the address; null: the newest, or on the phone the list. */
  threadId: string | null;
  onThread: (threadId: string | null) => void;
}

/** All conversations over the world: the list, and beside it the one that is open. Nothing here leaves the office. */
export const ChatsDialog = memo(function ChatsDialog({ open, onOpenChange, container, title, scope, threadId, onThread }: ChatsDialogProps) {
  const narrow = useIsMobile();
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [starting, start] = useTransition();
  /** What was already seen; it lives as long as the office does. */
  const seen = useRef(new Map<string, ChatView>());

  const reload = useCallback(() => {
    loadThreads().then(setThreads, () => toast.error("Die Chats ließen sich nicht laden."));
  }, []);
  useEffect(() => {
    if (open) reload();
  }, [open, reload]);
  const keep = useCallback((view: ChatView) => void seen.current.set(view.detail.thread.id, view), []);

  // On the company level the owner picks the project himself; inside a project the office has picked it already.
  const [picked, setPicked] = useState<string>(ALL);
  const names = useProjectNames();
  const filter = scope ?? (picked === ALL ? null : picked);
  const shown = threads && filter ? threads.filter((thread) => (filter === NONE ? !thread.projectId : thread.projectId === filter)) : threads;
  const choices = scope || !threads ? [] : [...new Set(threads.map((thread) => thread.projectId ?? NONE))];
  const current = threadId ?? (narrow ? null : (shown?.[0]?.id ?? null));

  function begin() {
    start(async () => {
      const result = await startThread(scope);
      if (!result.threadId) {
        toast.error(result.error ?? "Chat konnte nicht beginnen.");
        return;
      }
      onThread(result.threadId);
      reload();
    });
  }

  return (
    <StageDialog
      open={open}
      onOpenChange={onOpenChange}
      container={container}
      title={`Chats · ${title}`}
      description="Alle Gespräche mit dem Team"
      className={menuFrame}
      toolbar={
        narrow && current ? (
          <Button type="button" variant="outline" size="sm" onClick={() => onThread(null)}>
            <ArrowLeftIcon data-icon="inline-start" />
            Alle Chats
          </Button>
        ) : null
      }
    >
      <div className="flex min-h-0 flex-1">
        <aside className={cn("min-h-0 border-border/60", narrow ? (current ? "hidden" : "w-full") : "w-60 shrink-0 border-r @5xl:w-68", "flex flex-col")}>
          {choices.length > 1 ? (
            <div className="px-2 pt-2">
              <select aria-label="Chats nach Projekt filtern" value={picked} onChange={(event) => setPicked(event.target.value)} className={cn(selectField, "w-full")}>
                <option value={ALL}>Alle Projekte ({threads?.length ?? 0})</option>
                {choices.map((id) => (
                  <option key={id} value={id}>
                    {id === NONE ? "Firma, ohne Projekt" : (names[id] ?? id)} ({threads?.filter((thread) => (thread.projectId ?? NONE) === id).length ?? 0})
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="min-h-0 flex-1">
            <ThreadList threads={shown} scope={scope} selectedId={current} starting={starting} onSelect={onThread} onStart={begin} />
          </div>
        </aside>
        {current ? (
          <section aria-label="Gespräch" className="min-h-0 min-w-0 flex-1">
            <Conversation
              key={current}
              threadId={current}
              known={seen.current.get(current) ?? null}
              onLoaded={keep}
              onArchived={() => {
                seen.current.delete(current);
                onThread(null);
                reload();
              }}
            />
          </section>
        ) : narrow || shown === null ? null : (
          <Empty className="flex-1">
            <EmptyHeader>
              <EmptyTitle>Noch kein Gespräch</EmptyTitle>
              <EmptyDescription>Ein neuer Chat beginnt mit dem Assistenten. Er gibt die Arbeit an die passende Rolle; was nach außen wirkt, geschieht erst nach deiner Freigabe.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </div>
    </StageDialog>
  );
});
