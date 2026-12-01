"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { ArchiveIcon } from "lucide-react";
import { Button, Skeleton, toast } from "@ugur/ui";
import { archiveThread, loadChat } from "../../actions";
import type { ChatView } from "../../types";
import { ChatRoom } from "./ChatRoom";

interface ConversationProps {
  threadId: string;
  /** What was seen of it before: it is there at once and gets fresh in the background. */
  known: ChatView | null;
  onLoaded: (view: ChatView) => void;
  onArchived: () => void;
}

/** One conversation, loaded in place. Mounted anew for each thread. */
export function Conversation({ threadId, known, onLoaded, onArchived }: ConversationProps) {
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
      onRefresh={() => void load()}
      headerActions={
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Archivieren"
          title="Archivieren"
          disabled={archiving}
          onClick={() =>
            startArchive(async () => {
              const result = await archiveThread(threadId);
              if (result.ok) onArchived();
              else toast.error(result.error ?? "Archivieren fehlgeschlagen.");
            })
          }
        >
          <ArchiveIcon />
        </Button>
      }
    />
  );
}
