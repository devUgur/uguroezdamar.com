"use client";

import { useState, useTransition } from "react";
import { Button, Field, FieldDescription, FieldGroup, FieldLabel, Input, Spinner, Textarea, toast } from "@ugur/ui";
import { createInitiative } from "../../actions";
import type { OfficeScope, ThreadProject } from "../../types";
import { ProjectField } from "../board/ProjectField";
import { DESIGN_PROFILES } from "./phase";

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
  // Untouched, the intake decides whether the Designer draws it first, else the project's profile (O4, 05.12.2026);
  // the box starts as the profile says.
  const profile = projects.find((project) => project.id === projectId)?.profile ?? null;
  const byProfile = profile !== null && DESIGN_PROFILES.includes(profile);
  const [design, setDesign] = useState<boolean | null>(null);
  const withDesign = design ?? byProfile;

  function submit(form: FormData) {
    const title = String(form.get("title") ?? "").trim();
    const brief = String(form.get("brief") ?? "").trim();
    startTransition(async () => {
      const result = await createInitiative({ projectId, title, brief, ...(design === null ? {} : { design }) });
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
        <Field orientation="horizontal">
          <input id="initiative-design" type="checkbox" checked={withDesign} onChange={(event) => setDesign(event.target.checked)} className="size-4 accent-primary" />
          <FieldLabel htmlFor="initiative-design" className="font-normal">
            Mit Entwurf: Der Designer zeichnet die Oberfläche, du gibst sie frei, dann wird geplant.
          </FieldLabel>
        </Field>
        <FieldDescription className="-mt-3">{design === null ? `Ohne deine Wahl entscheidet der Eingang nach dem Inhalt; das Projektprofil sieht ${byProfile ? "einen Entwurf" : "keinen Entwurf"} vor.` : "Deine Wahl für dieses Vorhaben."}</FieldDescription>
        <Button type="submit" disabled={pending || !projectId} className="self-start">
          {pending ? <Spinner data-icon="inline-start" /> : null}
          Team planen lassen
        </Button>
      </FieldGroup>
    </form>
  );
}
