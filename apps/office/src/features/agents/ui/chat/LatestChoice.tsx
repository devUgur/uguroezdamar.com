"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@ugur/ui";
import { runNextStep, sendMessage } from "../../actions";
import type { ChatMessage, NextOption } from "../../types";
import { effectOf, placeOf } from "./choice";
import { NextChoices } from "./NextChoices";

/**
 * What a click on an option does (flow-plan K4), as the card announced it: the platform starts it, the office opens
 * the place where Ugur decides, or the option goes to the agent as his answer.
 */
function usePick(send: (text: string) => Promise<boolean>, onDone: () => void, recipient: string) {
  const router = useRouter();
  const [picked, setPicked] = useState<NextOption | null>(null);
  const [, start] = useTransition();
  const pick = (option: NextOption) => {
    setPicked(option);
    start(async () => {
      try {
        const effect = effectOf(option, recipient);
        const place = option.action ? placeOf(option.action) : null;
        if (effect.kind === "open" && place) {
          router.push(place);
          return;
        }
        const ran = option.action && effect.kind === "run" ? await runNextStep(option.action) : null;
        if (ran === null) {
          await send(option.label);
          return;
        }
        if (ran.ok) {
          toast.success(`Gestartet: ${option.label}`);
          onDone();
        } else toast.error(ran.error ?? "Das ging nicht.");
      } finally {
        setPicked(null);
      }
    });
  };
  return { picked, pick };
}

/** Puts the cursor into the conversation's text box, for an answer of Ugur's own. */
function focusComposer(from: HTMLElement | null) {
  const box = from?.closest("[data-chat-room]")?.querySelector<HTMLTextAreaElement>("textarea[data-composer]");
  box?.focus();
}

interface LatestChoiceProps {
  messages: readonly ChatMessage[];
  /** A run is going or a message is on its way: then there is nothing to choose. */
  busy: boolean;
  recipient: string;
  onSend: (text: string) => Promise<boolean>;
  onDone: () => void;
}

/** The choice under the newest answer of a chat, while it is the last word in the conversation. */
export function LatestChoice({ messages, busy, recipient, onSend, onDone }: LatestChoiceProps) {
  const { picked, pick } = usePick(onSend, onDone, recipient);
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const last = messages.findLast((message) => message.role === "user" || (message.role === "assistant" && Boolean(message.content?.trim())));
  if (busy || last?.role !== "assistant" || !last.next?.length) return null;
  return (
    <div ref={setAnchor}>
      <NextChoices options={last.next} question={last.nextQuestion} recipient={recipient} picked={picked} onPick={pick} onWrite={() => focusComposer(anchor)} />
    </div>
  );
}

interface ThreadChoiceProps {
  threadId: string;
  options: readonly NextOption[];
  question?: string;
  recipient: string;
  /** Only one choice on the page listens to the number keys. */
  keys?: boolean;
}

/** The choice under the newest answer of a run in the activity log; an answer goes to that run's conversation. */
export function ThreadChoice({ threadId, options, question, recipient, keys = true }: ThreadChoiceProps) {
  const send = async (text: string) => {
    const result = await sendMessage(threadId, text);
    if (!result.ok) toast.error(result.error ?? "Nachricht konnte nicht gesendet werden.");
    else toast.success(`Gesendet, ${recipient} arbeitet weiter.`);
    return result.ok;
  };
  const { picked, pick } = usePick(send, () => undefined, recipient);
  return <NextChoices options={options} question={question} recipient={recipient} picked={picked} onPick={pick} keys={keys} />;
}
