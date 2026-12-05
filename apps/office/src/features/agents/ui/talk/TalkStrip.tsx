"use client";

import { EarIcon, LoaderIcon, Volume2Icon } from "lucide-react";
import { cn } from "@ugur/core";
import { Button } from "@ugur/ui";
import type { AgentSummary } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import type { Talk, TalkPhase } from "./useTalk";

interface TalkStripProps {
  talk: Talk;
  partner: AgentSummary;
  className?: string;
}

const PHASE: Record<Exclude<TalkPhase, "off">, { label: (name: string) => string; hint: string }> = {
  waking: { label: (name) => `${name} wacht auf`, hint: "Die Stimme startet. Nach einer Pause dauert das bis zu einer Minute." },
  listening: { label: (name) => `${name} hört zu`, hint: "Sprich einfach. Eine Pause schickt es ab." },
  thinking: { label: (name) => `${name} denkt nach`, hint: "" },
  speaking: { label: (name) => `${name} spricht`, hint: "" },
};

/** With the speech model that chats nothing is sent and nobody takes turns: both simply talk. The caller opens (routes.ts). */
const CHAT_LISTENING = "Sag einfach hallo. Du kannst jederzeit dazwischenreden.";
/** The agent in a human voice hears the owner while it speaks. */
const AGENT_LISTENING = "Sprich einfach. Eine Pause schickt es ab, und du kannst jederzeit dazwischenreden.";

/**
 * The conversation where the text field was: who has the turn, what was understood, what is being said. The words of
 * the conversation are in the chat as well, so the screen reader is told only whose turn it is.
 */
export function TalkStrip({ talk, partner, className }: TalkStripProps) {
  if (talk.phase === "off") return null;
  const phase = PHASE[talk.phase];
  const chat = talk.voice === "chat";
  const listening = talk.phase === "listening";
  // The speech model shows what it says and keeps it while the owner answers; nothing is written down of him.
  const words = chat ? (talk.phase === "waking" ? "" : talk.saying) : talk.phase === "speaking" ? talk.saying : talk.heard;
  const line = words || (listening && chat ? CHAT_LISTENING : listening && talk.voice === "agent" ? AGENT_LISTENING : phase.hint);
  const busy = talk.phase === "thinking" || talk.phase === "waking";
  return (
    <div className={cn("flex min-h-9 min-w-0 items-center gap-2 px-2 py-1", className)}>
      <AgentAvatar agent={partner} size="sm" />
      <span aria-hidden className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", talk.phase === "listening" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
        {talk.phase === "listening" ? <EarIcon className="size-3.5 motion-safe:animate-pulse" /> : null}
        {busy ? <LoaderIcon className="size-3.5 motion-safe:animate-spin" /> : null}
        {talk.phase === "speaking" ? <Volume2Icon className="size-3.5 motion-safe:animate-pulse" /> : null}
      </span>
      <div className="grid min-w-0 flex-1 leading-tight">
        <span role="status" className="truncate text-xs text-muted-foreground">
          {phase.label(partner.name)}
        </span>
        <span aria-hidden className={cn("line-clamp-2 text-sm", (busy || !words || (chat && listening)) && "text-muted-foreground", !line && "invisible")}>
          {line || "…"}
        </span>
      </div>
      {chat || listening || talk.phase === "waking" ? null : (
        <Button type="button" variant="outline" size="sm" className="shrink-0 rounded-full" onClick={talk.interrupt}>
          Unterbrechen
        </Button>
      )}
    </div>
  );
}
