"use client";

import { useState, useTransition } from "react";
import { Button, Field, FieldDescription, FieldGroup, FieldLabel, Input, Spinner, Textarea, toast } from "@ugur/ui";
import { createInitiative } from "../../actions";
import type { OfficeScope, ThreadProject } from "../../types";
import { ProjectField } from "../board/ProjectField";

interface NewInitiativeFormProps {
  scope: OfficeScope;
  projects: ThreadProject[];
  onCreated: () => void;
}

/** Ugur describes a wish (ADR 0041); the team plans it and asks where something is missing. */
export function NewInitiativeForm({ scope, projects, onCreated }: NewInitiativeFormProps) {
  const [pending, startTransition] = useTransition();
  const [chosen, setChosen] = useState(projects[0]?.id ?? "");
  const projectId = scope ?? chosen;

  function submit(form: FormData) {
    const title = String(form.get("title") ?? "").trim();
    const brief = String(form.get("brief") ?? "").trim();
    startTransition(async () => {
      const result = await createInitiative({ projectId, title, brief });
      if (!result.ok) {
        toast.error(result.error ?? "Vorhaben konnte nicht starten.");
        return;
      }
      toast.success("Das Team plant. Rückfragen erscheinen unter „Wartet auf dich“.");
      onCreated();
    });
  }

  return (
    <form action={submit}>
      <FieldGroup className="gap-5">
        <p className="text-sm text-muted-foreground">Beschreib in deinen Worten, was entstehen soll und wofür. Das Team fragt nach, wo etwas fehlt.</p>
        {scope ? null : <ProjectField id="initiative-project" projects={projects} value={chosen} onChange={setChosen} />}
        <Field>
          <FieldLabel htmlFor="initiative-title">Kurzer Titel</FieldLabel>
          <Input id="initiative-title" name="title" required maxLength={200} />
        </Field>
        <Field>
          <FieldLabel htmlFor="initiative-brief">Was soll entstehen?</FieldLabel>
          <Textarea id="initiative-brief" name="brief" required minLength={20} maxLength={10_000} rows={10} />
          <FieldDescription>Für wen, wie soll es ablaufen, was ist dir wichtig und was nicht?</FieldDescription>
        </Field>
        <Button type="submit" disabled={pending || !projectId} className="self-start">
          {pending ? <Spinner data-icon="inline-start" /> : null}
          Team planen lassen
        </Button>
      </FieldGroup>
    </form>
  );
}
