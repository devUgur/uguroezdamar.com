"use client";

import { useTransition } from "react";
import { toast } from "@ugur/ui";
import { runNextStep, sendMessage } from "../../actions";
import type { ChatMessage, NextOption } from "../../types";
import { NextChoices } from "./NextChoices";

/**
 * What a click on an option does (flow-plan K4): starting a ticket or a sprint the platform does itself; every other
 * option goes to the agent as Ugur's message.
 */
function usePick(send: (text: string) => Promise<boolean>, onDone: () => void) {
  const [picking, start] = useTransition();
  const pick = (option: NextOption) =>
    start(async () => {
      const ran = option.action ? await runNextStep(option.action) : null;
      if (ran === null) {
        await send(option.label);
        return;
      }
      if (ran.ok) {
        toast.success(`Erledigt: ${option.label}`);
        onDone();
      } else toast.error(ran.error ?? "Das ging nicht.");
    });
  return { picking, pick };
}

interface LatestChoiceProps {
  messages: readonly ChatMessage[];
  /** A run is going or a message is on its way: then there is nothing to choose. */
  busy: boolean;
  onSend: (text: string) => Promise<boolean>;
  onDone: () => void;
}

/** The choice under the newest answer of a chat, while it is the last word in the conversation. */
export function LatestChoice({ messages, busy, onSend, onDone }: LatestChoiceProps) {
  const { picking, pick } = usePick(onSend, onDone);
  const last = messages.findLast((message) => message.role === "user" || (message.role === "assistant" && Boolean(message.content?.trim())));
  if (busy || last?.role !== "assistant" || !last.next?.length) return null;
  return <NextChoices options={last.next} disabled={picking} onPick={pick} />;
}

interface ThreadChoiceProps {
  threadId: string;
  options: readonly NextOption[];
  /** Only one choice on the page listens to the number keys. */
  keys?: boolean;
}

/** The choice under the newest answer of a run in the activity log; a pick goes to that run's conversation. */
export function ThreadChoice({ threadId, options, keys = true }: ThreadChoiceProps) {
  const send = async (text: string) => {
    const result = await sendMessage(threadId, text);
    if (!result.ok) toast.error(result.error ?? "Nachricht konnte nicht gesendet werden.");
    else toast.success("Gesendet, der Agent arbeitet weiter.");
    return result.ok;
  };
  const { picking, pick } = usePick(send, () => undefined);
  return <NextChoices options={options} disabled={picking} onPick={pick} keys={keys} />;
}
