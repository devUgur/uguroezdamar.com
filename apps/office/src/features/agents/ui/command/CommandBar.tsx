"use client";

import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { SendHorizontalIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Button, Kbd, Textarea, toast } from "@ugur/ui";
import { openVoice, sendToAgents, type ActionResult } from "../../actions";
import type { AgentSummary, OfficeScope } from "../../types";
import { VoiceButton } from "../chat/VoiceButton";
import { useStagePrefs } from "../hud/useStagePrefs";
import type { AgentLiveState } from "../office/agentState";
import { TalkButton } from "../talk/TalkButton";
import { TalkStrip } from "../talk/TalkStrip";
import { useTalk } from "../talk/useTalk";
import { RecipientPicker } from "./RecipientPicker";
import { defaultRecipients, followSelection, recipientIds, runsFor, type Recipients } from "./recipients";

export interface CommandBarProps {
  /** Everybody one can talk to: the agents, the developer once per seat. */
  agents: AgentSummary[];
  absent: readonly string[];
  states: Record<string, AgentLiveState>;
  scope: OfficeScope;
  /** Says and changes which project the message is about. */
  scopeSwitch?: ReactNode;
  /** Who is selected in the office: a single recipient follows. */
  selectedAgent: string | null;
  /** A message went out: a new conversation may exist now. */
  onSent?: () => void;
  /** A question of the team waits: what is typed is the answer to it, as in a chat, and goes to nobody else. */
  answering?: { to: string; onAnswer: (text: string) => Promise<ActionResult> } | null;
  className?: string;
}

/** How long the field says what became of a message. */
const NOTE_MS = 3_500;

/** A key that types nothing into a field: "/" then focuses the bar, as in a game's chat. */
function typingSomewhere(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

/**
 * The office's own input, bottom centre: speak or write to one agent, several or all. Each one answers in its
 * conversation in this scope, the one the inspector follows. With one person chosen it also holds a spoken
 * conversation, in the voice chosen under Settings → Darstellung.
 */
export const CommandBar = memo(function CommandBar({ agents, absent, states, scope, scopeSwitch, selectedAgent, onSent, answering = null, className }: CommandBarProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  /** What became of the last message, said quietly in the empty field: the world shows the rest. */
  const [note, setNote] = useState("");
  const [recipients, setRecipients] = useState<Recipients>(() => defaultRecipients(agents, selectedAgent));
  const field = useRef<HTMLTextAreaElement>(null);
  const names = (ids: string[]) => ids.map((id) => agents.find((agent) => agent.id === id)?.name ?? id).join(", ");

  useEffect(() => setRecipients((current) => followSelection(current, agents, selectedAgent)), [agents, selectedAgent]);

  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || typingSomewhere(event.target)) return;
      event.preventDefault();
      field.current?.focus();
    };
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(""), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);

  const ids = recipientIds(recipients, agents);
  // A conversation aloud is with one person who is there; the team as a whole is written to.
  const only = recipients !== "all" && ids.length === 1 ? ids[0] : undefined;
  const partner = only && !absent.includes(only) ? (agents.find((agent) => agent.id === only) ?? null) : null;
  const [prefs] = useStagePrefs();
  const talk = useTalk({
    partner: partner?.id ?? null,
    voice: prefs?.talkVoice,
    talkOver: prefs?.talkOver,
    session: (to, lane) => openVoice(to, prefs?.talkLanguage ?? "de", lane),
    language: prefs?.talkLanguage,
    send: async (said, turn) => {
      if (!partner) return null;
      const [sent] = await sendToAgents([partner.id], scope, said, turn);
      if (sent?.ok) onSent?.();
      return sent ?? null;
    },
    onError: (message) => toast.error(message),
  });
  const talking = talk.phase !== "off" && partner !== null;

  async function answer(value: string, onAnswer: (text: string) => Promise<ActionResult>) {
    setSending(true);
    setText("");
    try {
      const result = await onAnswer(value);
      if (result.ok) return;
      setText(value);
      toast.error(result.error ?? "Antwort konnte nicht gesendet werden.");
    } catch (error) {
      setText(value);
      toast.error(error instanceof Error ? error.message : "Antwort konnte nicht gesendet werden.");
    } finally {
      setSending(false);
    }
  }

  async function submit() {
    const value = text.trim();
    if (!value || sending) return;
    if (answering) return answer(value, answering.onAnswer);
    if (!ids.length) return;
    setSending(true);
    setText("");
    try {
      const results = await sendToAgents(recipients === "all" ? "all" : ids, scope, value);
      const failed = results.filter((result) => !result.ok);
      const sent = results.filter((result) => result.ok);
      if (failed.length) {
        toast.error(`Nicht angekommen bei ${names(failed.map((result) => result.to))}`, { description: failed[0]?.error ?? failed[0]?.message });
        if (!sent.length) setText(value);
      }
      if (sent.length) onSent?.();
      // No toast for what went well: the message rises over whoever got it, and the field says it in a word.
      const only = sent.length === 1 ? sent[0] : undefined;
      if (only && recipients === "all") setNote(`Gesendet: ${names([only.to])} verteilt an das Team.`);
      else if (only) setNote(only.busy ? `${names([only.to])} liest es beim nächsten Schritt.` : `Gesendet an ${names([only.to])}.`);
      else if (sent.length) setNote(`Gesendet an ${sent.length} Agenten.`);
    } catch (error) {
      setText(value);
      toast.error(error instanceof Error ? error.message : "Nachricht konnte nicht gesendet werden.");
    } finally {
      setSending(false);
    }
  }

  const runs = runsFor(recipients, agents);
  const placeholder = note
    ? note
    : answering
    ? `Antwort an ${answering.to} …`
    : recipients === "all" ? "An das Team: der Assistent verteilt …" : runs > 1 ? `An ${runs} Agenten, ${runs} Läufe parallel …` : `Nachricht an ${names(ids) || "…"} …`;
  return (
    <form
      aria-label={answering ? `Antwort an ${answering.to}` : "Nachricht an die Agenten"}
      className={cn("pointer-events-auto flex flex-wrap items-end gap-1 rounded-2xl border border-border bg-background/95 p-1.5 shadow-lg @xl/stage:flex-nowrap", className)}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {scopeSwitch}
      {answering ? null : <RecipientPicker agents={agents} absent={absent} states={states} value={recipients} onChange={setRecipients} />}
      {talking ? <TalkStrip talk={talk} partner={partner} className="order-first flex-1 basis-full @xl/stage:order-none @xl/stage:basis-0" /> : null}
      <label htmlFor="office-command" className="sr-only">
        Nachricht
      </label>
      <Textarea
        ref={field}
        id="office-command"
        value={text}
        rows={1}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // The world's camera keys stay out of the field.
          event.stopPropagation();
          if (event.key === "Escape") field.current?.blur();
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void submit();
          }
        }}
        placeholder={placeholder}
        className={cn("order-first max-h-40 min-h-9 min-w-0 flex-1 basis-full resize-none border-0 bg-transparent px-2 py-2 shadow-none focus-visible:ring-0 @xl/stage:order-none @xl/stage:basis-0 dark:bg-transparent", talking && "hidden")}
      />
      {/* Where the stage is narrow the field has the first row to itself; project and recipient stay left below it, voice and send right. */}
      <span aria-hidden className="flex-1 @xl/stage:hidden" />
      {text || talking ? null : (
        <Kbd className="mb-2 hidden lg:inline-flex" title="Mit / ins Eingabefeld">
          /
        </Kbd>
      )}
      {talking ? null : <VoiceButton value={text} onChange={setText} disabled={sending} className="rounded-full" />}
      <TalkButton talk={talk} partnerName={partner?.name ?? null} disabled={sending} />
      <Button type="submit" size="icon" className={cn("rounded-full", talking && "hidden")} aria-label="Senden" title="Senden (Enter)" disabled={sending || talking || !text.trim() || (!answering && !ids.length)}>
        <SendHorizontalIcon />
      </Button>
    </form>
  );
});
