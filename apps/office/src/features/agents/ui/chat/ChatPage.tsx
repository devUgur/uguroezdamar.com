"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArchiveIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import { archiveThread } from "../../actions";
import type { ModelCatalog, ThreadDetail } from "../../types";
import { ChatRoom } from "./ChatRoom";

interface ChatPageProps {
  detail: ThreadDetail;
  catalog: ModelCatalog;
  liveOrigin: string | null;
}

/** The thread on /chat/[threadId]: the stored history reloads through the router. */
export function ChatPage({ detail, catalog, liveOrigin }: ChatPageProps) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  return (
    <ChatRoom
      detail={detail}
      catalog={catalog}
      liveOrigin={liveOrigin}
      onRefresh={() => startRefresh(() => router.refresh())}
      headerActions={
        <form action={archiveThread.bind(null, detail.thread.id)}>
          <Button type="submit" variant="ghost" size="icon-sm" aria-label="Archivieren" title="Archivieren">
            <ArchiveIcon />
          </Button>
        </form>
      }
    />
  );
}
