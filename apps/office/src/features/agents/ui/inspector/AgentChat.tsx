"use client";

import { useState } from "react";
import { cn } from "@ugur/core";
import { toast } from "@ugur/ui";
import { openAgentChat, sendMessage } from "../../actions";
import type { AgentSummary } from "../../types";
import { ChatRoom } from "../chat/ChatRoom";
import { Composer } from "../chat/Composer";
import { shownThread } from "./agentThreads";
import { pickConversation, pickedConversation, pickKey } from "./conversationPick";
import { ThreadSwitcher } from "./ThreadSwitcher";
import { useAgentThreads, useChatView } from "./useAgentThreads";

interface AgentChatProps {
  agent: AgentSummary;
  /** Scope from the office navigation: null is the company level. */
  projectId: string | null;
  scopeName: string | null;
  /** The machine whose developer one talks to; null: the cloud, and every other agent. */
  seatId?: string | null;
  /** Changes when the agent begins or ends something: the list of its conversations is asked for again. */
  pulse?: string;
}

/** A new conversation is being written: nothing is picked. */
const NEW = "new";

/**
 * Every conversation of the agent in the scope, one of them in sight: the one picked, otherwise the newest, where the
 * agent was last at work. It follows the agent until one picks another. Looking at an agent creates nothing: a new
 * conversation begins with its first message.
 */
export function AgentChat({ agent, projectId, scopeName, seatId = null, pulse = "" }: AgentChatProps) {
  const key = pickKey(agent.id, seatId, projectId);
  const { threads, failed, reload } = useAgentThreads({ agentId: agent.id, scope: projectId, seatId, pulse });
  const [picked, setPicked] = useState<string | null>(() => pickedConversation(key));
  const writing = picked === NEW || threads?.length === 0;
  const shown = threads && !writing ? shownThread(threads, picked) : null;
  const chat = useChatView(shown?.id ?? null);
  const newPlace = scopeName ? `im Projekt ${scopeName}` : "auf Firmenebene, ohne Repository";

  function pick(next: string | null) {
    // Writing a new one is not kept: coming back shows the conversations again.
    pickConversation(key, next === NEW ? null : next);
    setPicked(next);
  }

  async function begin(text: string): Promise<boolean> {
    try {
      const opened = await openAgentChat(agent.id, true, projectId, seatId);
      const result = await sendMessage(opened.detail.thread.id, text);
      if (!result.ok) toast.error(result.error ?? "Nachricht konnte nicht gesendet werden.");
      // The conversation exists now, also when the message failed: the next try continues it.
      pick(opened.detail.thread.id);
      reload();
      return result.ok;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gespräch konnte nicht beginnen.");
      return false;
    }
  }

  if (failed && threads === null) return <p className="p-4 text-sm text-destructive">{failed}</p>;
  if (threads === null || (shown && !chat.view && !chat.failed)) return <p className="p-4 text-sm text-muted-foreground">Gespräche werden geladen …</p>;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {threads.length ? (
        <ThreadSwitcher agentName={agent.name} threads={threads} shown={shown} scope={projectId} newPlace={newPlace} onPick={pick} onNew={() => pick(NEW)} />
      ) : null}
      {shown && chat.failed ? <p className="p-4 text-sm text-destructive">{chat.failed}</p> : null}
      {shown && chat.view && !chat.failed ? (
        <div aria-busy={!chat.current} className={cn("flex min-h-0 flex-1 flex-col transition-opacity", !chat.current && "opacity-60")}>
          <ChatRoom
            key={chat.view.detail.thread.id}
            detail={chat.view.detail}
            catalog={chat.view.catalog}
            liveOrigin={chat.view.liveOrigin}
            onRefresh={chat.refresh}
            scopeLocked
            compact
            recipient={agent.name}
          />
        </div>
      ) : null}
      {shown ? null : (
        <>
          <div className="flex min-h-0 flex-1 flex-col items-start gap-2 overflow-y-auto p-4 text-sm text-muted-foreground">
            <p>
              {scopeName
                ? `Neues Gespräch im Projekt ${scopeName}. ${agent.name} liest das Repository; was geschrieben wird, entscheidet die Autonomie des Projekts.`
                : `Neues Gespräch auf Firmenebene, ohne Repository. Für Arbeit am Code wähle links ein Projekt.`}
            </p>
            {seatId ? <p>{agent.name} antwortet hier und liest das Repository über GitHub. Was an diesem Rechner gebaut wird, läuft als Ticket von der Tafel, mit dem dort angemeldeten Coding-CLI.</p> : null}
          </div>
          <Composer running={false} recipient={agent.name} onSend={begin} onStop={() => undefined} />
        </>
      )}
    </div>
  );
}
