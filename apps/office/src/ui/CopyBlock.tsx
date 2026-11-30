"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { Button, toast } from "@ugur/ui";

/** One command to copy, exactly as it is typed. */
export function CopyBlock({ command, label }: { command: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      toast.error("Kopieren nicht möglich. Bitte den Text markieren.");
    }
  }
  return (
    <div className="flex min-w-0 items-center gap-1 rounded-md border border-border/60 bg-muted/60 pr-1">
      <code className="min-w-0 flex-1 overflow-x-auto px-3 py-2 font-mono text-xs whitespace-pre">{command}</code>
      <Button type="button" variant="ghost" size="icon-xs" onClick={copy} aria-label={copied ? "Kopiert" : `Kopieren: ${label}`}>
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Button>
    </div>
  );
}
