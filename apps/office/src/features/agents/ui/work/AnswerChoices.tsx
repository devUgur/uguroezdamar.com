"use client";

import { Button } from "@ugur/ui";

interface AnswerChoicesProps {
  /** Ja and Nein, or the options of a choice. */
  options: readonly string[];
  /** The asking agent's recommendation, one of the options. */
  recommended: string | null;
  /** The answer picked so far; without it the recommendation is the filled button. */
  selected?: string | null;
  disabled?: boolean;
  onPick: (option: string) => void;
}

/** The answers to a question as buttons, the recommended one marked, so that Ugur answers with one click. */
export function AnswerChoices({ options, recommended, selected, disabled, onPick }: AnswerChoicesProps) {
  const filled = selected === undefined ? recommended : selected;
  return (
    <div role="group" aria-label="Antworten" className="flex flex-wrap gap-1.5">
      {options.map((option) => (
        <Button
          key={option}
          type="button"
          size="sm"
          variant={option === filled ? "primary" : "outline"}
          disabled={disabled}
          aria-pressed={selected === undefined ? undefined : option === selected}
          onClick={() => onPick(option)}
        >
          {option}
          {option === recommended ? <span className="text-[0.6875rem] font-normal opacity-80">empfohlen</span> : null}
        </Button>
      ))}
    </div>
  );
}
