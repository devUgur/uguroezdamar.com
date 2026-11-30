"use client";

import { MicIcon, MicOffIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Button, toast } from "@ugur/ui";
import { useVoiceInput } from "./useVoiceInput";

interface VoiceButtonProps {
  /** What stands in the field; dictation continues after it. */
  value: string;
  onChange: (text: string) => void;
  disabled?: boolean;
  size?: "icon" | "icon-sm";
  className?: string;
}

/** Speaking instead of typing; hidden where the browser cannot listen. */
export function VoiceButton({ value, onChange, disabled, size = "icon", className }: VoiceButtonProps) {
  const voice = useVoiceInput(value, onChange, (message) => toast.error(message));
  if (!voice.supported) return null;
  const label = voice.listening ? "Spracheingabe beenden" : "Spracheingabe";
  return (
    <Button
      type="button"
      variant={voice.listening ? "destructive" : "ghost"}
      size={size}
      aria-label={label}
      aria-pressed={voice.listening}
      title={voice.listening ? label : `${label} (die Erkennung macht der Browser)`}
      disabled={disabled}
      onClick={voice.toggle}
      className={cn(voice.listening && "motion-safe:animate-pulse", className)}
    >
      {voice.listening ? <MicOffIcon /> : <MicIcon />}
    </Button>
  );
}
