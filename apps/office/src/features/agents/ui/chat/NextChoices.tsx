"use client";

import { useEffect } from "react";
import { ArrowUpRightIcon, MessageSquareIcon, PencilLineIcon, ZapIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Badge, Kbd, Spinner } from "@ugur/ui";
import type { NextOption } from "../../types";
import { effectOf, type Effect } from "./choice";

interface NextChoicesProps {
  options: readonly NextOption[];
  /** The agent's heading for the choice; a neutral one without it. */
  question?: string;
  /** Who gets an option that is sent as an answer. */
  recipient: string;
  /** The option being carried out; the others wait. */
  picked?: NextOption | null;
  onPick: (option: NextOption) => void;
  /** Whether the number keys pick; off where another choice on the page has them. */
  keys?: boolean;
  /** Where Ugur writes his own answer instead; without it the card only says that he can. */
  onWrite?: () => void;
}

/** True while Ugur types or a control has the focus: then a key belongs there, not to the choice. */
function busyTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(target.tagName);
}

const EFFECT_ICON: Record<Effect["kind"], typeof ZapIcon> = { run: ZapIcon, open: ArrowUpRightIcon, say: MessageSquareIcon };

/**
 * The choice under the newest answer (flow-plan K4), in the manner of a coding CLI's question: a heading, the options
 * numbered with a sentence why, the recommended one marked, and what a click does. Keys 1 to n pick, Enter takes the
 * recommendation; writing in the box below stays the free answer.
 */
export function NextChoices({ options, question, recipient, picked = null, onPick, keys = true, onWrite }: NextChoicesProps) {
  const busy = picked !== null;
  useEffect(() => {
    if (busy || !keys) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || busyTarget(event.target)) return;
      const option = event.key === "Enter" ? options.find((entry) => entry.recommended) : options[Number(event.key) - 1];
      if (!option) return;
      event.preventDefault();
      onPick(option);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [options, busy, onPick, keys]);

  return (
    <section aria-label={question ?? "Wie geht es weiter?"} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3">
      <header className="flex items-baseline justify-between gap-3 px-1">
        <h3 className="text-sm font-medium">{question ?? "Wie geht es weiter?"}</h3>
        {keys ? (
          <p className="hidden shrink-0 text-xs text-muted-foreground sm:block">
            <Kbd>1</Kbd>–<Kbd>{options.length}</Kbd> wählen · <Kbd>Enter</Kbd> Empfehlung
          </p>
        ) : null}
      </header>
      <ol className="flex flex-col gap-1">
        {options.map((option, index) => {
          const effect = effectOf(option, recipient);
          const Icon = EFFECT_ICON[effect.kind];
          const chosen = picked?.label === option.label;
          return (
            <li key={option.label}>
              <button
                type="button"
                disabled={busy}
                onClick={() => onPick(option)}
                className={cn(
                  "group flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
                  option.recommended ? "border-primary/40 bg-primary/5 hover:bg-primary/10" : "border-transparent hover:border-border hover:bg-accent",
                  busy && !chosen && "opacity-50",
                )}
              >
                <Kbd className={cn("mt-0.5", option.recommended && "bg-primary text-primary-foreground")}>{chosen ? <Spinner className="size-3" /> : index + 1}</Kbd>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
                    {option.label}
                    {option.recommended ? <Badge variant="secondary">Empfohlen</Badge> : null}
                  </span>
                  {option.detail ? <span className="text-xs text-muted-foreground">{option.detail}</span> : null}
                  <span className="flex items-center gap-1 text-xs text-muted-foreground/80">
                    <Icon aria-hidden className="size-3" />
                    {chosen ? "wird ausgeführt …" : effect.text}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {onWrite ? (
        <button
          type="button"
          disabled={busy}
          onClick={onWrite}
          className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PencilLineIcon aria-hidden className="size-3.5" />
          Etwas anderes: selbst schreiben
        </button>
      ) : (
        <p className="flex items-center gap-2 px-3 text-xs text-muted-foreground">
          <PencilLineIcon aria-hidden className="size-3.5" />
          Etwas anderes? Im Gespräch selbst schreiben.
        </p>
      )}
    </section>
  );
}
