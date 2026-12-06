"use client";

import { memo, useCallback, useEffect, useState, useTransition } from "react";
import { Button, Skeleton, toast } from "@ugur/ui";
import { archiveThread, loadChat } from "../../actions";
import type { ChatView } from "../../types";
import { ChatRoom } from "./ChatRoom";

interface ConversationProps {
  threadId: string;
  /** What was seen of it before: it is there at once and gets fresh in the background. */
  known: ChatView | null;
  onLoaded: (view: ChatView) => void;
  onArchived: (threadId: string) => void;
  /** The bar of the chats menu, where its controls go. */
  bar: HTMLElement | null;
}

/** One conversation, loaded in place. Mounted anew for each thread; renders only with its own data, not with the menu around it. */
export const Conversation = memo(function Conversation({ threadId, known, onLoaded, onArchived, bar }: ConversationProps) {
  const [view, setView] = useState(known);
  const [failed, setFailed] = useState(false);
  const [archiving, startArchive] = useTransition();
  const load = useCallback(
    () =>
      loadChat(threadId).then(
        (next) => {
          setView(next);
          setFailed(false);
          onLoaded(next);
        },
        () => setFailed(true),
      ),
    [threadId, onLoaded],
  );
  useEffect(() => void load(), [load]);
  const refresh = useCallback(() => void load(), [load]);
  const archive = useCallback(
    () =>
      startArchive(async () => {
        const result = await archiveThread(threadId);
        if (result.ok) onArchived(threadId);
        else toast.error(result.error ?? "Archivieren fehlgeschlagen.");
      }),
    [threadId, onArchived],
  );

  if (!view) {
    return failed ? (
      <div className="flex flex-col items-start gap-3 p-6">
        <p role="alert" className="text-sm text-destructive">
          Das Gespräch ließ sich nicht laden. Vielleicht gibt es es nicht mehr.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
          Noch einmal versuchen
        </Button>
      </div>
    ) : (
      <div role="status" aria-label="Gespräch wird geladen" className="flex flex-col gap-4 p-6">
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-16 w-4/5" />
      </div>
    );
  }

  return (
    <ChatRoom
      detail={view.detail}
      catalog={view.catalog}
      liveOrigin={view.liveOrigin}
      onRefresh={refresh}
      bar={bar}
      archiving={archiving}
      onArchive={archive}
    />
  );
});
