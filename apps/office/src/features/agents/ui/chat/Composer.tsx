"use client";

import { useState, type ReactNode } from "react";
import { ArrowUpIcon, SquareIcon } from "lucide-react";
import { Button, Textarea } from "@ugur/ui";
import { VoiceButton } from "./VoiceButton";

interface ComposerProps {
  running: boolean;
  /** Who reads it; defaults to the chef. */
  recipient?: string;
  /** Below the text: what belongs to the conversation, such as its model. */
  tools?: ReactNode;
  /** Under the box, quiet text: where the conversation belongs and what it used. */
  footer?: ReactNode;
  onSend: (text: string) => Promise<boolean>;
  onStop: () => void;
}

/** A keyboard on glass has no Shift+Enter within reach: there Enter breaks the line and the button sends. */
const onTouch = () => window.matchMedia?.("(pointer: coarse)").matches === true;
/** On a phone a finger needs 44px; with a mouse the row stays slim. */
const TOUCH = "pointer-coarse:size-11";

/**
 * One box for text and tools. Enter sends, Shift+Enter breaks the line (on a touch screen Enter breaks it and the
 * button sends); during a run a message joins it at the next step.
 */
export function Composer({ running, recipient = "Assistent", tools, footer, onSend, onStop }: ComposerProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  async function submit() {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setText("");
    const ok = await onSend(value);
    if (!ok) setText(value);
    setSending(false);
  }

  return (
    <div className="shrink-0 p-3 pt-0">
      <form
        className="flex flex-col rounded-xl border border-input bg-card transition-shadow focus-within:ring-2 focus-within:ring-ring"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label htmlFor="chat-input" className="sr-only">
          Nachricht an den Agenten
        </label>
        <Textarea
          id="chat-input"
          value={text}
          rows={1}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && !onTouch()) {
              event.preventDefault();
              void submit();
            }
          }}
          placeholder={running ? "Hinweis für den laufenden Auftrag …" : `Nachricht an ${recipient} …`}
          data-composer
          className="max-h-40 min-h-11 resize-none border-0 bg-transparent px-3 py-2.5 shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <div className="flex items-center gap-1 p-1.5 pt-0">
          <div className="flex min-w-0 flex-1 items-center gap-1">{tools}</div>
          <VoiceButton value={text} onChange={setText} disabled={sending} size="icon-sm" className={TOUCH} />
          {running ? (
            <Button type="button" variant="outline" size="icon-sm" className={TOUCH} aria-label="Stopp" title="Stopp" onClick={onStop}>
              <SquareIcon />
            </Button>
          ) : null}
          <Button type="submit" size="icon-sm" className={TOUCH} aria-label="Senden" title="Senden" disabled={sending || !text.trim()}>
            <ArrowUpIcon />
          </Button>
        </div>
      </form>
      {footer ? <div className="flex min-w-0 items-center justify-between gap-2 px-1 pt-1">{footer}</div> : null}
    </div>
  );
}
