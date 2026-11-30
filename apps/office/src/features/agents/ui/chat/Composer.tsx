"use client";

import { useState } from "react";
import { SendHorizontalIcon, SquareIcon } from "lucide-react";
import { Button, Textarea } from "@ugur/ui";

interface ComposerProps {
  running: boolean;
  /** Who reads it; defaults to the chef. */
  recipient?: string;
  onSend: (text: string) => Promise<boolean>;
  onStop: () => void;
}

/** Enter sends, Shift+Enter breaks the line. While a run is going, a message joins it at the next step. */
export function Composer({ running, recipient = "Chef-Agent", onSend, onStop }: ComposerProps) {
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
    <form
      className="flex shrink-0 items-end gap-2 border-t border-border bg-background p-3"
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
        rows={2}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void submit();
          }
        }}
        placeholder={running ? "Hinweis für den laufenden Auftrag …" : `Nachricht an ${recipient} …`}
        className="max-h-48 min-h-11 flex-1 resize-none"
      />
      {running ? (
        <Button type="button" variant="outline" size="icon" aria-label="Stopp" title="Stopp" onClick={onStop}>
          <SquareIcon />
        </Button>
      ) : null}
      <Button type="submit" size="icon" aria-label="Senden" title="Senden" disabled={sending || !text.trim()}>
        <SendHorizontalIcon />
      </Button>
    </form>
  );
}
