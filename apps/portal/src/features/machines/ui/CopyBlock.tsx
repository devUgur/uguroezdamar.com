"use client";

import { useState } from "react";

interface CopyBlockProps {
  /** The command exactly as it is typed. */
  command: string;
  /** What the command is, for screen readers ("Copy: connect the machine"). */
  label: string;
}

/** One command to copy: the text in a monospace line and a button that puts it on the clipboard. */
export function CopyBlock({ command, label }: CopyBlockProps) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex min-w-0 max-w-full items-stretch overflow-hidden rounded-md border border-border bg-muted">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-pre px-3 py-2 font-mono text-xs leading-6">{command}</code>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy: ${label}`}
        className="shrink-0 border-l border-border bg-background px-3 text-xs font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}
