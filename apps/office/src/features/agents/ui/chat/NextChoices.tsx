"use client";

import { useEffect } from "react";
import { Button } from "@ugur/ui";
import type { NextOption } from "../../types";

interface NextChoicesProps {
  options: readonly NextOption[];
  disabled?: boolean;
  onPick: (option: NextOption) => void;
  /** Whether the number keys pick; off where another choice on the page has them. */
  keys?: boolean;
}

const LETTERS = "ABCDE";

/** True while Ugur types somewhere: then a digit is text, not a choice. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/**
 * The choice under the newest answer (flow-plan K4): A to E, the recommended one filled. A click or the keys 1 to 5
 * (outside a text field) pick one; writing in the field below stays the free answer.
 */
export function NextChoices({ options, disabled, onPick, keys = true }: NextChoicesProps) {
  useEffect(() => {
    if (disabled || !keys) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || typing(event.target)) return;
      const index = Number(event.key) - 1;
      const option = Number.isInteger(index) ? options[index] : undefined;
      if (!option) return;
      event.preventDefault();
      onPick(option);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [options, disabled, onPick, keys]);

  return (
    <div role="group" aria-label="Wie geht es weiter?" className="flex flex-col gap-1.5">
      <p className="text-xs text-muted-foreground">{keys ? `Weiter mit (Taste 1–${options.length}) oder selbst schreiben:` : "Weiter mit oder selbst schreiben:"}</p>
      <ol className="flex flex-col items-start gap-1.5">
        {options.map((option, index) => (
          <li key={option.label} className="max-w-full">
            <Button
              type="button"
              size="sm"
              variant={option.recommended ? "primary" : "outline"}
              disabled={disabled}
              className="h-auto max-w-full justify-start whitespace-normal py-1.5 text-left"
              onClick={() => onPick(option)}
            >
              <span aria-hidden className="font-mono text-xs opacity-70">
                {LETTERS[index]}
              </span>
              <span className="min-w-0">{option.label}</span>
              {option.recommended ? <span className="text-[0.6875rem] font-normal opacity-80">empfohlen</span> : null}
            </Button>
          </li>
        ))}
      </ol>
    </div>
  );
}
