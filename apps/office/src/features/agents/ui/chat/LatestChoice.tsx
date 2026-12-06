"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon } from "lucide-react";
import { toast } from "@ugur/ui";
import { runNextStep } from "../../actions";
import type { ChatMessage, NextOption } from "../../types";
import { changeAddress } from "../office/address";
import { effectOf, placeOf } from "./choice";
import { choiceKey, decide, useDecided } from "./decided";
import { NextChoices } from "./NextChoices";

/**
 * Goes where the decision is made. A place in the office changes the office's own address, which the office follows at
 * once; the router would change the address without the office noticing, and the click seemed to do nothing.
 */
function useOpenPlace() {
  const router = useRouter();
  return (place: string) => {
    if (!place.startsWith("/?")) {
      router.push(place);
      return;
    }
    const target = new URLSearchParams(place.slice(2));
    changeAddress(
      (query) => {
        for (const name of [...query.keys()]) query.delete(name);
        for (const [name, value] of target) query.set(name, value);
      },
      { leave: true },
    );
  };
}

/**
 * What a click on an option does (flow-plan K4), as the card announced it: the platform starts it, the office opens
 * the place where Ugur decides, or the option goes to the agent as his answer. What the platform started is noted as
 * decided, so the card gives way to what was chosen.
 */
function usePick(key: string, send: (text: string) => Promise<boolean>, onDone: () => void, recipient: string) {
  const openPlace = useOpenPlace();
  const [picked, setPicked] = useState<NextOption | null>(null);
  const [, start] = useTransition();
  const pick = (option: NextOption) => {
    setPicked(option);
    start(async () => {
      try {
        const effect = effectOf(option, recipient);
        const place = option.action ? placeOf(option.action) : null;
        if (effect.kind === "open" && place) {
          openPlace(place);
          return;
        }
        const ran = option.action && effect.kind === "run" ? await runNextStep(option.action) : null;
        if (ran === null) {
          if (await send(option.label)) decide(key, option.label);
          return;
        }
        if (ran.ok) {
          decide(key, option.label);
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
  threadId: string;
  messages: readonly ChatMessage[];
  /** A run is going or a message is on its way: then there is nothing to choose. */
  busy: boolean;
  recipient: string;
  onSend: (text: string) => Promise<boolean>;
  onDone: () => void;
}

/**
 * The choice under the newest answer of a conversation, while it is the last word in it. The one place where a choice
 * is made: the Verlauf points here.
 */
export function LatestChoice({ threadId, messages, busy, recipient, onSend, onDone }: LatestChoiceProps) {
  const last = messages.findLast((message) => message.role === "user" || (message.role === "assistant" && Boolean(message.content?.trim())));
  const key = last?.role === "assistant" ? choiceKey(threadId, last.at, last.content ?? "") : "";
  const decided = useDecided(key || null);
  const { picked, pick } = usePick(key, onSend, onDone, recipient);
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  if (busy || last?.role !== "assistant" || !last.next?.length) return null;
  if (decided) {
    return (
      <p className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
        <CheckIcon aria-hidden className="size-3.5 text-room-dev" />
        Gewählt: {decided}
      </p>
    );
  }
  return (
    <div ref={setAnchor}>
      <NextChoices options={last.next} question={last.nextQuestion} recipient={recipient} picked={picked} onPick={pick} onWrite={() => focusComposer(anchor)} />
    </div>
  );
}
