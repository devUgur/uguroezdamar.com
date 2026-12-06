"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Field, FieldLabel, Textarea } from "@ugur/ui";
import { acceptDelivery, updateTask } from "../../actions";
import type { OfficeTask, TaskPreview } from "../../types";
import { PreviewLinks } from "./PreviewLinks";
import { COMPLETION_NOTE } from "./transitions";

type Work = () => Promise<{ ok: boolean; error?: string }>;

interface AcceptancePanelProps {
  task: OfficeTask;
  /** The team's flow waits for this acceptance: the pull request is merged with it. */
  viaTeam: boolean;
  /** The previews of the ticket's open pull requests: the result to look at before deciding. */
  previews: TaskPreview[];
  pending: boolean;
  run: (work: Work, success: string) => void;
}

/**
 * What Ugur does with a ticket in QA, in one decision. After a passed QA it is one click: "okay, weiter" merges the pull
 * request, closes the ticket and lets the sprint go on. Only an acceptance against the QA asks him for a reason. The
 * preview of the pull request comes first: the result is looked at, not only its QA verdict.
 */
export function AcceptancePanel({ task, viaTeam, previews, pending, run }: AcceptancePanelProps) {
  const [note, setNote] = useState("");
  const passed = task.latestReview?.verdict === "pass";
  const rework = () => run(() => updateTask(task.id, { status: "in_progress" }), "Geht zurück an das Team.");

  if (passed) {
    return (
      <section className="flex flex-col gap-2 rounded-md border border-border p-3">
        <h3 className="font-sans text-sm font-medium">QA hat bestanden. Passt es für dich?</h3>
        <PreviewLinks previews={previews} />
        <p className="text-xs text-muted-foreground">
          {viaTeam ? "Ein Klick merged den Pull Request, schließt das Ticket und gibt den nächsten Schritt frei." : "Ein Klick schließt das Ticket."}
        </p>
        <Button disabled={pending} onClick={() => run(viaTeam ? () => acceptDelivery(task.id) : () => updateTask(task.id, { status: "done" }), viaTeam ? "Gemergt und abgeschlossen." : "Abgeschlossen.")}>
          {viaTeam ? "Passt – mergen und weiter" : "Passt – abschließen"}
        </Button>
        <Button variant="secondary" disabled={pending} onClick={rework}>
          Ändern lassen
        </Button>
        <Link href={task.projectId ? `/settings/projects/${task.projectId}` : "/settings/autonomy"} className="text-xs text-muted-foreground underline underline-offset-2">
          Ohne dich: In der Betriebsart „Selbstständig“ mergt das Team bestandene Tickets selbst.
        </Link>
      </section>
    );
  }

  const noteValid = note.trim().length >= COMPLETION_NOTE.min && note.trim().length <= COMPLETION_NOTE.max;
  return (
    <form
      className="flex flex-col gap-2 rounded-md border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => updateTask(task.id, { status: "done", completionNote: note.trim() }), "Abgenommen.");
      }}
    >
      <h3 className="font-sans text-sm font-medium">Die QA hat nicht bestanden.</h3>
      <PreviewLinks previews={previews} />
      <Button type="button" disabled={pending} onClick={rework}>
        Ändern lassen
      </Button>
      <Field>
        <FieldLabel htmlFor="task-note">Passt es trotzdem? Kurz begründen (mind. {COMPLETION_NOTE.min} Zeichen)</FieldLabel>
        <Textarea id="task-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={COMPLETION_NOTE.max} rows={3} />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending || !noteValid}>
        Trotzdem abschließen
      </Button>
    </form>
  );
}
