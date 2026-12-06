"use client";

import { useState, useTransition } from "react";
import { Button, Field, FieldDescription, FieldGroup, FieldLabel, Input, Spinner, Textarea, ToggleGroup, ToggleGroupItem, toast } from "@ugur/ui";
import { createTask } from "../../actions";
import type { OfficeScope, OfficeTask, ThreadProject } from "../../types";
import { PRIORITIES, PRIORITY_LABEL } from "./filter";
import { ProjectField } from "./ProjectField";

interface NewTaskFormProps {
  projects: ThreadProject[];
  /** The board's scope; on the company level the project is chosen here. */
  scope: OfficeScope;
  onCreated: () => void;
  onCancel: () => void;
}

/** A new backlog task with acceptance criteria, the same path the Product Owner uses (task_create). */
export function NewTaskForm({ projects, scope, onCreated, onCancel }: NewTaskFormProps) {
  const [pending, startTransition] = useTransition();
  const [projectId, setProjectId] = useState(scope ?? projects[0]?.id ?? "");
  const [priority, setPriority] = useState<OfficeTask["priority"]>("normal");

  function submit(form: FormData) {
    const title = String(form.get("title") ?? "").trim();
    if (!title || !projectId) return;
    startTransition(async () => {
      const result = await createTask({
        projectId,
        title,
        description: String(form.get("description") ?? "").trim(),
        acceptanceCriteria: String(form.get("acceptanceCriteria") ?? "").trim(),
        priority,
      });
      if (!result.ok) {
        toast.error(result.error ?? "Aufgabe konnte nicht angelegt werden.");
        return;
      }
      toast.success("Aufgabe im Backlog.");
      onCreated();
    });
  }

  return (
    <form action={submit}>
      <FieldGroup className="gap-5">
        {scope ? null : <ProjectField id="task-project" projects={projects} value={projectId} onChange={setProjectId} />}
        <Field>
          <FieldLabel htmlFor="task-title">Titel</FieldLabel>
          <Input id="task-title" name="title" required maxLength={200} />
        </Field>
        <Field>
          <FieldLabel htmlFor="task-description">Ziel und Kontext</FieldLabel>
          <Textarea id="task-description" name="description" rows={3} maxLength={10_000} />
        </Field>
        <Field>
          <FieldLabel htmlFor="task-criteria">Abnahmekriterien</FieldLabel>
          <Textarea id="task-criteria" name="acceptanceCriteria" rows={3} maxLength={5_000} />
          <FieldDescription>Eine je Zeile. Ohne Kriterien kann QA nicht bestehen.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel id="task-priority">Priorität</FieldLabel>
          <ToggleGroup type="single" variant="outline" size="sm" value={priority} onValueChange={(value) => setPriority((current) => PRIORITIES.find((entry) => entry === value) ?? current)} aria-labelledby="task-priority" className="w-full">
            {PRIORITIES.map((entry) => (
              <ToggleGroupItem key={entry} value={entry} className="flex-1 px-1.5">
                {PRIORITY_LABEL[entry]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
        <div className="flex gap-2">
          <Button type="submit" disabled={pending || !projectId}>
            {pending ? <Spinner data-icon="inline-start" /> : null}
            Anlegen
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Abbrechen
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
