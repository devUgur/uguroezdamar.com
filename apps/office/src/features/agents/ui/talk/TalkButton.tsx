"use client";

import { AudioLinesIcon, PhoneOffIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Button } from "@ugur/ui";
import type { Talk } from "./useTalk";

interface TalkButtonProps {
  talk: Talk;
  /** Who would be talked with; null: nobody is chosen, or more than one. */
  partnerName: string | null;
  disabled?: boolean;
  className?: string;
}

/** Begins and ends a spoken conversation with whoever the input is addressed to; hidden where the browser cannot hold one. */
export function TalkButton({ talk, partnerName, disabled, className }: TalkButtonProps) {
  if (!talk.supported) return null;
  const active = talk.phase !== "off";
  const label = active ? "Gespräch beenden" : partnerName ? `Mit ${partnerName} sprechen` : "Zum Sprechen eine Person wählen";
  return (
    <Button
      type="button"
      variant={active ? "destructive" : "ghost"}
      size="icon"
      aria-label={label}
      aria-pressed={active}
      title={active ? `${label} (Esc)` : partnerName ? `${label} (${talk.voice === "human" ? "menschliche Stimme, nur zum Reden" : "Erkennung und Stimme macht der Browser"})` : label}
      disabled={!active && (disabled || !partnerName)}
      onClick={active ? talk.stop : talk.start}
      className={cn("rounded-full", className)}
    >
      {active ? <PhoneOffIcon /> : <AudioLinesIcon />}
    </Button>
  );
}
