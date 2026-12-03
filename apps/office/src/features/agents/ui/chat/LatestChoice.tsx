"use client";

import { useTransition } from "react";
import { toast } from "@ugur/ui";
import { runNextStep } from "../../actions";
import type { ChatMessage, NextOption } from "../../types";
import { NextChoices } from "./NextChoices";

interface LatestChoiceProps {
  messages: readonly ChatMessage[];
  /** A run is going or a message is on its way: then there is nothing to choose. */
  busy: boolean;
  onSend: (text: string) => Promise<boolean>;
  onDone: () => void;
}

/**
 * The choice under the newest answer, while it is the last word in the conversation (flow-plan K4). Starting a ticket
 * or a sprint the platform does itself; every other option goes to the agent as Ugur's message.
 */
export function LatestChoice({ messages, busy, onSend, onDone }: LatestChoiceProps) {
  const [picking, startPick] = useTransition();
  const last = messages.findLast((message) => message.role === "user" || (message.role === "assistant" && Boolean(message.content?.trim())));
  if (busy || last?.role !== "assistant" || !last.next?.length) return null;

  const pick = (option: NextOption) =>
    startPick(async () => {
      const ran = option.action ? await runNextStep(option.action) : null;
      if (ran === null) {
        await onSend(option.label);
        return;
      }
      if (ran.ok) {
        toast.success(`Erledigt: ${option.label}`);
        onDone();
      } else toast.error(ran.error ?? "Das ging nicht.");
    });

  return <NextChoices options={last.next} disabled={picking} onPick={pick} />;
}
