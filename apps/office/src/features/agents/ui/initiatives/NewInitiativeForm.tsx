"use client";

import { useState, useTransition } from "react";
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@ugur/ui";
import { createInitiative } from "../../actions";
import type { OfficeScope, ThreadProject } from "../../types";

interface NewInitiativeFormProps {
  scope: OfficeScope;
  projects: ThreadProject[];
  onCreated: () => void;
}

const fieldClass = "rounded-md border border-border bg-background p-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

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
    <form action={submit} className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">Beschreib in deinen Worten, was entstehen soll und wofür. Das Team fragt nach, wo etwas fehlt.</p>
      {scope ? null : (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Projekt
          <Select value={chosen} onValueChange={setChosen}>
            <SelectTrigger className="h-9" aria-label="Projekt">
              <SelectValue>{projects.find((project) => project.id === chosen)?.name ?? "Projekt wählen"}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {projects.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Kurzer Titel
        <input name="title" required maxLength={200} className={fieldClass} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Was soll entstehen, für wen, wie soll es ablaufen? Was ist dir wichtig, was nicht?
        <textarea name="brief" required minLength={20} maxLength={10_000} rows={10} className={fieldClass} />
      </label>
      <Button type="submit" disabled={pending || !projectId} className="self-start">
        {pending ? "Wird gestartet …" : "Team planen lassen"}
      </Button>
    </form>
  );
}
