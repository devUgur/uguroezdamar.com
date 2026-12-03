"use client";

import { useState } from "react";
import { Button } from "@ugur/ui";
import type { OfficeDesign } from "../../types";

interface DesignDecisionProps {
  design: OfficeDesign;
  pending: boolean;
  onApprove: () => void;
  /** Sends the design back to the Designer with what should change. */
  onRevise: (changes: string) => void;
}

const fieldClass = "rounded-md border border-border bg-background p-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** What Ugur decides about a finished design before anything is planned (O4): approve it, or ask for changes. */
export function DesignDecision({ design, pending, onApprove, onRevise }: DesignDecisionProps) {
  const [revising, setRevising] = useState(false);
  const [changes, setChanges] = useState("");
  const usable = !design.problems.length;

  return (
    <section aria-label="Entscheidung über den Entwurf" className="flex flex-col gap-3 rounded-lg border border-border p-3 text-sm">
      <p>
        Der Entwurf ist fertig. Mit der Freigabe kommt er als Pull Request nach <code className="font-mono text-xs">{design.path}</code>, und der Planer plant gegen ihn. Passt etwas nicht,
        schick ihn mit deinen Änderungen zurück: Der Designer zeichnet ihn neu.
      </p>
      {usable ? null : (
        <div className="flex flex-col gap-1 rounded-md border border-destructive/40 p-2 text-xs">
          <p>So lässt er sich nicht freigeben:</p>
          <ul className="list-disc pl-4">
            {design.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}
      {revising ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onRevise(changes);
          }}
        >
          <label className="flex flex-col gap-1">
            <span>Was soll sich am Entwurf ändern?</span>
            <textarea
              rows={4}
              autoFocus
              className={fieldClass}
              placeholder="Zum Beispiel: Die Bestätigung bekommt einen Kalender-Link, das Formular nur drei Felder."
              value={changes}
              maxLength={4_000}
              onChange={(event) => setChanges(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending || changes.trim().length < 10}>
              An den Designer senden
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setRevising(false)}>
              Doch nicht
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={pending || !usable} onClick={onApprove}>
            Entwurf freigeben
          </Button>
          <Button type="button" variant={usable ? "outline" : "primary"} disabled={pending} onClick={() => setRevising(true)}>
            Änderungen verlangen
          </Button>
        </div>
      )}
    </section>
  );
}
