"use client";

import { useState } from "react";
import { Button } from "@ugur/ui";
import type { OfficePlan } from "../../types";

interface PlanDecisionProps {
  plan: OfficePlan | null;
  pending: boolean;
  onApprove: () => void;
  /** Sends the plan back with what should change. */
  onRevise: (changes: string) => void;
}

const fieldClass = "rounded-md border border-border bg-background p-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** What Ugur decides about a finished plan: approve it, or send it back with what should change. */
export function PlanDecision({ plan, pending, onApprove, onRevise }: PlanDecisionProps) {
  const [revising, setRevising] = useState(false);
  const [changes, setChanges] = useState("");
  const sprints = plan?.sprints.length ?? 0;
  const requests = plan?.changeRequests ?? [];

  return (
    <section aria-label="Entscheidung über den Plan" className="flex flex-col gap-3 rounded-lg border border-border p-3 text-sm">
      <p>
        {sprints > 1
          ? `Der Plan ist fertig. Mit der Freigabe startet Sprint 1; die weiteren ${sprints - 1} folgen von selbst, jeweils wenn der vorige fertig ist.`
          : sprints === 1
            ? "Der Plan ist fertig. Mit der Freigabe startet der Sprint."
            : "Die Planung ist abgeschlossen, schlägt aber keinen Sprint vor. Nach der Freigabe startet nichts von selbst."}{" "}
        Passt etwas nicht, schick ihn mit deinen Änderungen zurück: Der Planer schreibt ihn neu, und nichts entsteht doppelt.
      </p>
      {requests.length ? (
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
          <p>Deine bisherigen Änderungswünsche, im Plan oben berücksichtigt:</p>
          <ol className="list-decimal pl-4">
            {requests.map((request) => (
              <li key={request.version} className="whitespace-pre-line">
                {request.text}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {revising ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onRevise(changes);
          }}
        >
          <label className="flex flex-col gap-1">
            <span>Was soll sich am Plan ändern?</span>
            <textarea
              rows={4}
              autoFocus
              className={fieldClass}
              placeholder="Zum Beispiel: Ticket X in den ersten Sprint, Y streichen, Sprint 2 in zwei kleinere teilen."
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
          <Button type="button" disabled={pending} onClick={onApprove}>
            Planung freigeben
          </Button>
          <Button type="button" variant="outline" disabled={pending} onClick={() => setRevising(true)}>
            Änderungen verlangen
          </Button>
        </div>
      )}
    </section>
  );
}
