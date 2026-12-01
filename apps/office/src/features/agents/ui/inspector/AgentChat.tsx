"use client";

import { useCallback, useEffect, useState } from "react";
import { Maximize2Icon, MessageSquarePlusIcon } from "lucide-react";
import { Button, toast } from "@ugur/ui";
import { ThreadLink } from "../chat/ThreadLink";
import { findAgentChat, loadChat, openAgentChat, sendMessage } from "../../actions";
import type { AgentSummary, ChatView } from "../../types";
import { ChatRoom } from "../chat/ChatRoom";
import { Composer } from "../chat/Composer";

interface AgentChatProps {
  agent: AgentSummary;
  /** Scope from the office navigation: null is the company level. */
  projectId: string | null;
  scopeName: string | null;
  /** The machine whose developer one talks to; null: the cloud, and every other agent. */
  seatId?: string | null;
}

/**
 * The agent's newest conversation in this scope. Looking at an agent creates nothing: a new conversation begins with
 * its first message.
 */
export function AgentChat({ agent, projectId, scopeName, seatId = null }: AgentChatProps) {
  /** undefined: loading; null: no conversation yet. */
  const [view, setView] = useState<ChatView | null | undefined>(undefined);
  const [failed, setFailed] = useState<string | null>(null);
  const [fresh, setFresh] = useState(false);

  useEffect(() => {
    let cancelled = false;
    findAgentChat(agent.id, projectId, seatId).then(
      (found) => !cancelled && setView((current) => current ?? found),
      (error: unknown) => !cancelled && setFailed(error instanceof Error ? error.message : "Gespräch konnte nicht geladen werden."),
    );
    return () => {
      cancelled = true;
    };
  }, [agent.id, projectId, seatId]);

  const threadId = view?.detail.thread.id;
  const refresh = useCallback(() => {
    if (!threadId) return;
    loadChat(threadId).then(
      (next) => setView(next),
      () => toast.error("Verlauf konnte nicht neu geladen werden."),
    );
  }, [threadId]);

  async function begin(text: string): Promise<boolean> {
    try {
      const opened = await openAgentChat(agent.id, true, projectId, seatId);
      const result = await sendMessage(opened.detail.thread.id, text);
      if (!result.ok) toast.error(result.error ?? "Nachricht konnte nicht gesendet werden.");
      // The conversation exists now, also when the message failed: the next try continues it.
      setView(await loadChat(opened.detail.thread.id));
      setFresh(false);
      return result.ok;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gespräch konnte nicht beginnen.");
      return false;
    }
  }

  if (failed) return <p className="p-4 text-sm text-destructive">{failed}</p>;
  if (view === undefined) return <p className="p-4 text-sm text-muted-foreground">Gespräch wird geladen …</p>;
  if (view === null || fresh) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex min-h-0 flex-1 flex-col items-start gap-2 overflow-y-auto p-4 text-sm text-muted-foreground">
          <p>
            {scopeName
              ? `Neues Gespräch im Projekt ${scopeName}. ${agent.name} liest das Repository; was geschrieben wird, entscheidet die Autonomie des Projekts.`
              : `Neues Gespräch auf Firmenebene, ohne Repository. Für Arbeit am Code wähle links ein Projekt.`}
          </p>
          {seatId ? <p>{agent.name} antwortet hier und liest das Repository über GitHub. Was an diesem Rechner gebaut wird, läuft als Ticket von der Tafel, mit dem dort angemeldeten Coding-CLI.</p> : null}
          {view ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setFresh(false)}>
              Zum letzten Gespräch
            </Button>
          ) : null}
        </div>
        <Composer running={false} recipient={agent.name} onSend={begin} onStop={() => undefined} />
      </div>
    );
  }
  return (
    <ChatRoom
      key={view.detail.thread.id}
      detail={view.detail}
      catalog={view.catalog}
      liveOrigin={view.liveOrigin}
      onRefresh={refresh}
      scopeLocked
      compact
      recipient={agent.name}
      headerActions={
        <>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Neues Gespräch" title="Neues Gespräch" onClick={() => setFresh(true)}>
            <MessageSquarePlusIcon />
          </Button>
          <Button asChild variant="ghost" size="icon-sm">
            <ThreadLink threadId={view.detail.thread.id} aria-label="Gespräch in voller Breite" title="Gespräch in voller Breite">
              <Maximize2Icon />
            </ThreadLink>
          </Button>
        </>
      }
    />
  );
}
