"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { cn } from "@ugur/core";
import { MessagesSquareIcon, PlusIcon } from "lucide-react";
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, toast } from "@ugur/ui";
import type { WindowControl } from "@/src/ui/window/control";
import { StageWindow } from "@/src/ui/window/StageWindow";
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
  control: WindowControl;
  /** The stage beside the inspector. */
  container: HTMLElement | null;
  title: string;
  scope: OfficeScope;
  /** The conversation of the address; null: the newest. */
  threadId: string | null;
  onThread: (threadId: string | null) => void;
}

/**
 * All conversations over the world: the list, and beside it the one that is open. Nothing here leaves the office.
 * Where the window is narrow the conversation takes all of it, and the list comes as a sheet from the left.
 */
export const ChatsDialog = memo(function ChatsDialog({ control, container, title, scope, threadId, onThread }: ChatsDialogProps) {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [starting, start] = useTransition();
  /** What was already seen; it lives as long as the office does. */
  const seen = useRef(new Map<string, ChatView>());
  /** The narrow frame's sheet, the body it lies in, and the button that gets the focus back. */
  const [listOpen, setListOpen] = useState(false);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const listButton = useRef<HTMLButtonElement>(null);
  /** Where the open conversation puts its controls: the menu's own bar, so there is one row above it and not two. */
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  /** Titles as the conversations themselves last said them; a new chat gets its title after the first answer. */
  const [titles, setTitles] = useState<Record<string, string>>({});
  // Minimized it keeps what it has; it loads anew each time it opens.
  const open = control.state !== "closed";

  const reload = useCallback(() => {
    loadThreads().then(setThreads, () => toast.error("Die Chats ließen sich nicht laden."));
  }, []);
  useEffect(() => {
    if (open) reload();
    else setListOpen(false);
  }, [open, reload]);
  const keep = useCallback((view: ChatView) => {
    const { id, title } = view.detail.thread;
    seen.current.set(id, view);
    if (title) setTitles((known) => (known[id] === title ? known : { ...known, [id]: title }));
  }, []);

  // On the company level the owner picks the project himself; inside a project the office has picked it already.
  const [picked, setPicked] = useState<string>(ALL);
  const filter = scope ?? (picked === ALL ? null : picked);
  const shown = useMemo(() => (threads && filter ? threads.filter((thread) => (filter === NONE ? !thread.projectId : thread.projectId === filter)) : threads), [threads, filter]);
  const current = threadId ?? shown?.[0]?.id ?? null;
  const heading = current ? (titles[current] ?? threads?.find((thread) => thread.id === current)?.title ?? "Neuer Chat") : "Chats";

  // Stable, as everything the list and the conversation get: opening and closing the menu renders neither anew.
  const select = useCallback(
    (id: string) => {
      setListOpen(false);
      onThread(id);
    },
    [onThread],
  );
  const begin = useCallback(() => {
    start(async () => {
      const result = await startThread(scope);
      if (!result.threadId) {
        toast.error(result.error ?? "Chat konnte nicht beginnen.");
        return;
      }
      setListOpen(false);
      onThread(result.threadId);
      reload();
    });
  }, [scope, onThread, reload]);
  const archived = useCallback(
    (id: string) => {
      seen.current.delete(id);
      onThread(null);
      reload();
    },
    [onThread, reload],
  );

  const panel = <ThreadPanel threads={threads} shown={shown} scope={scope} picked={picked} onPick={setPicked} current={current} starting={starting} onSelect={select} onStart={begin} />;

  return (
    <StageWindow
      id="chats"
      control={control}
      container={container}
      icon={MessagesSquareIcon}
      title={heading}
      subtitle={title}
      description={`Chats · ${title}: alle Gespräche mit dem Team`}
      toolbar={
        <div className="flex items-center gap-0.5">
          <div ref={setBar} className="contents" />
          <Button ref={listButton} type="button" variant="ghost" size="icon-sm" className="@3xl:hidden" aria-label={`Alle Chats${shown ? ` (${shown.length})` : ""}`} title="Alle Chats" aria-expanded={listOpen} onClick={() => setListOpen(true)}>
            <MessagesSquareIcon />
          </Button>
        </div>
      }
    >
      <div ref={setFrame} className="relative flex min-h-0 flex-1">
        <aside className="hidden min-h-0 w-60 shrink-0 flex-col border-r border-border/60 @3xl:flex @5xl:w-68">{panel}</aside>
        <Sheet open={listOpen} onOpenChange={setListOpen}>
          <SheetContent
            container={frame}
            side="left"
            className="w-4/5 max-w-xs gap-0 border-border/60 p-0 sm:max-w-xs @3xl:hidden"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              listButton.current?.focus({ preventScroll: true });
            }}
          >
            <SheetHeader className="border-b border-border/60 px-4 py-3 pr-12">
              <SheetTitle className="font-serif text-base leading-none">Alle Chats</SheetTitle>
              <SheetDescription className="sr-only">Ein Gespräch wählen oder ein neues beginnen</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1">{panel}</div>
          </SheetContent>
        </Sheet>
        {current ? (
          <section aria-label="Gespräch" className="min-h-0 min-w-0 flex-1">
            <Conversation
              key={current}
              threadId={current}
              known={seen.current.get(current) ?? null}
              onLoaded={keep}
              bar={bar}
              onArchived={archived}
            />
          </section>
        ) : shown === null ? null : (
          <Empty className="flex-1">
            <EmptyHeader>
              <EmptyTitle>Noch kein Gespräch</EmptyTitle>
              <EmptyDescription>Ein neuer Chat beginnt mit dem Assistenten. Er gibt die Arbeit an die passende Rolle; was nach außen wirkt, geschieht erst nach deiner Freigabe.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="@3xl:hidden">
              <Button type="button" size="sm" onClick={begin} disabled={starting}>
                <PlusIcon data-icon="inline-start" />
                Neuer Chat
              </Button>
            </EmptyContent>
          </Empty>
        )}
      </div>
    </StageWindow>
  );
});

interface ThreadPanelProps {
  threads: Thread[] | null;
  /** Those the filter lets through. */
  shown: Thread[] | null;
  scope: OfficeScope;
  picked: string;
  onPick: (id: string) => void;
  current: string | null;
  starting: boolean;
  onSelect: (threadId: string) => void;
  onStart: () => void;
}

/** The filter over the projects and the list below it: the same beside the conversation and in the sheet. */
const ThreadPanel = memo(function ThreadPanel({ threads, shown, scope, picked, onPick, current, starting, onSelect, onStart }: ThreadPanelProps) {
  const names = useProjectNames();
  const choices = scope || !threads ? [] : [...new Set(threads.map((thread) => thread.projectId ?? NONE))];
  return (
    <div className="flex h-full min-h-0 flex-col">
      {choices.length > 1 ? (
        <div className="px-2 pt-2">
          <select aria-label="Chats nach Projekt filtern" value={picked} onChange={(event) => onPick(event.target.value)} className={cn(selectField, "w-full")}>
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
        <ThreadList threads={shown} scope={scope} selectedId={current} starting={starting} onSelect={onSelect} onStart={onStart} />
      </div>
    </div>
  );
});
