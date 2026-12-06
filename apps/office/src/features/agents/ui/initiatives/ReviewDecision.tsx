"use client";

import { useState } from "react";
import { Button } from "@ugur/ui";
import type { OfficeDelivery, ReviewPatch } from "../../types";

interface ReviewDecisionProps {
  review: OfficeDelivery;
  patch: ReviewPatch | null;
  pending: boolean;
  onApprove: () => void;
  /** Sends the review back with what should change. */
  onRevise: (changes: string) => void;
  /** Goes on without the patch: the next sprint starts as planned. */
  onSkip: () => void;
}

const fieldClass = "rounded-md border border-border bg-background p-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * What Ugur decides after a sprint (ADR 0059, Z4): the planner's patch against the plan, line by line, with why it
 * cannot be applied if it does not fit. He applies it, sends it back, or goes on without it.
 */
export function ReviewDecision({ review, patch, pending, onApprove, onRevise, onSkip }: ReviewDecisionProps) {
  const [revising, setRevising] = useState(false);
  const [changes, setChanges] = useState("");
  const lines = patch?.lines ?? [];
  const problems = patch?.problems ?? [];
  const canApply = review.status === "awaiting_acceptance" && lines.length > 0 && problems.length === 0;

  return (
    <section aria-label="Rückblick nach dem Sprint" className="flex flex-col gap-3 rounded-lg border border-destructive/40 p-3 text-sm">
      <h3 className="font-sans text-sm font-medium">Rückblick nach dem Sprint</h3>
      {review.status === "waiting_owner" && review.note ? <p className="text-muted-foreground">{review.note}</p> : null}
      {patch?.reasons ? <p className="whitespace-pre-line break-words">{patch.reasons}</p> : null}
      {lines.length ? (
        <div className="flex flex-col gap-1">
          <p>Der Planer schlägt vor:</p>
          <ul className="list-disc pl-4">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {problems.length ? (
        <div role="alert" className="flex flex-col gap-1 text-destructive">
          <p>So lässt sich der Patch nicht anwenden:</p>
          <ul className="list-disc pl-4">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Der nächste Sprint startet erst nach deiner Entscheidung. Ohne Änderung weiter heißt: Der Plan bleibt, wie er ist.
      </p>
      {revising ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onRevise(changes);
          }}
        >
          <label className="flex flex-col gap-1">
            <span>Was soll der Planer anders vorschlagen?</span>
            <textarea
              rows={3}
              autoFocus
              className={fieldClass}
              placeholder="Zum Beispiel: Ticket X nicht streichen, die Doku erst in Sprint 4."
              value={changes}
              maxLength={4_000}
              onChange={(event) => setChanges(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending || changes.trim().length < 10}>
              An den Planer senden
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setRevising(false)}>
              Doch nicht
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {canApply ? (
            <Button type="button" disabled={pending} onClick={onApprove}>
              Änderungen übernehmen
            </Button>
          ) : null}
          <Button type="button" variant="outline" disabled={pending} onClick={() => setRevising(true)}>
            Änderungen verlangen
          </Button>
          <Button type="button" variant="ghost" disabled={pending} onClick={onSkip}>
            Ohne Änderung weiter
          </Button>
        </div>
      )}
    </section>
  );
}
