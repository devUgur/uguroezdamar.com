"use client";

import { useState, useTransition } from "react";
import { HammerIcon } from "lucide-react";
import { Button, Field, FieldDescription, FieldGroup, FieldLabel, Spinner, Textarea, toast } from "@ugur/ui";
import { createInitiative } from "../../actions";
import type { OfficeInitiative, OfficeScope, ThreadProject } from "../../types";
import { ProjectName } from "../projects/marks";
import { FOCUS_CHARS, planningProjects, workOrder } from "./work";

interface SendToWorkFormProps {
  scope: OfficeScope;
  projects: ThreadProject[];
  initiatives: OfficeInitiative[];
  onSent: () => void;
}

/**
 * Sends the team to work in one project, several or all, without a wish: it looks at each project, asks Ugur where a
 * decision is his, and plans the next step. One planning per project; a project whose team already plans is left out.
 */
export function SendToWorkForm({ scope, projects, initiatives, onSent }: SendToWorkFormProps) {
  const [pending, startTransition] = useTransition();
  const busy = planningProjects(initiatives);
  const free = projects.filter((project) => !busy.has(project.id));
  const [chosen, setChosen] = useState<string[]>(() => (scope ? [scope] : free.slice(0, 1).map((project) => project.id)));
  const [focus, setFocus] = useState("");
  const picked = free.filter((project) => chosen.includes(project.id));
  const all = free.length > 1 && picked.length === free.length;

  function submit() {
    startTransition(async () => {
      const failed: string[] = [];
      // One after another: every planning is a run of its own, and the first refusal (budget, limits) says why.
      for (const project of picked) {
        const result = await createInitiative({ projectId: project.id, ...workOrder(project.name, focus) });
        if (!result.ok) failed.push(`${project.name}: ${result.error ?? "nicht gestartet"}`);
      }
      const started = picked.length - failed.length;
      if (failed.length) toast.error(failed.length === 1 ? "Ein Projekt ist nicht gestartet." : `${failed.length} Projekte sind nicht gestartet.`, { description: failed.join(" · ") });
      if (!started) return;
      toast.success(started === 1 ? "Das Team sieht sich das Projekt an." : `Das Team sieht sich ${started} Projekte an.`, { description: "Rückfragen kommen als Sprechblase; du antwortest im Eingabefeld." });
      onSent();
    });
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <FieldGroup className="gap-5">
        <p className="text-sm text-muted-foreground">
          Das Team sieht sich das Projekt an: Ziel, offene Tickets, Code und CI. Es fragt dich, wo eine Entscheidung bei dir liegt, und plant den nächsten Schritt. Ob danach ohne deine Freigabe gebaut wird,
          bestimmt die Autonomie des Projekts.
        </p>
        <Field>
          <FieldLabel>Wo</FieldLabel>
          <div className="flex flex-wrap gap-1.5">
            {projects.map((project) => {
              const on = chosen.includes(project.id) && !busy.has(project.id);
              return (
                <Button
                  key={project.id}
                  type="button"
                  size="sm"
                  variant={on ? "primary" : "outline"}
                  aria-pressed={on}
                  disabled={busy.has(project.id)}
                  title={busy.has(project.id) ? "Das Team plant hier schon oder wartet auf dich." : undefined}
                  onClick={() => setChosen((current) => (current.includes(project.id) ? current.filter((id) => id !== project.id) : [...current, project.id]))}
                >
                  <ProjectName id={project.id} />
                </Button>
              );
            })}
          </div>
          {free.length > 1 ? (
            <Button type="button" variant="link" size="sm" className="h-auto self-start p-0" onClick={() => setChosen(all ? [] : free.map((project) => project.id))}>
              {all ? "Keines" : `Alle ${free.length} Projekte`}
            </Button>
          ) : null}
          <FieldDescription>
            {busy.size ? "Ausgegraut: Dort plant das Team schon oder wartet auf dich. " : ""}
            Je Projekt läuft eine Planung (Assistent, dann Planer). {picked.length > 1 ? `${picked.length} Projekte sind ${picked.length} Planungen; sie teilen sich Budget und Kontingent.` : ""}
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="work-focus">Hinweis (optional)</FieldLabel>
          <Textarea id="work-focus" value={focus} maxLength={FOCUS_CHARS} rows={3} onChange={(event) => setFocus(event.target.value)} placeholder="z. B. zuerst die Tests stabil machen" />
          <FieldDescription>Ohne Hinweis entscheidet das Team anhand des Projektziels, was am meisten bringt.</FieldDescription>
        </Field>
        <Button type="submit" disabled={pending || !picked.length} className="self-start">
          {pending ? <Spinner data-icon="inline-start" /> : <HammerIcon data-icon="inline-start" />}
          {picked.length > 1 ? `In ${picked.length} Projekten an die Arbeit` : "An die Arbeit"}
        </Button>
      </FieldGroup>
    </form>
  );
}
