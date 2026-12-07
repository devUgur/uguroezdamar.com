import { Button } from "@ugur/ui";
import { setCoder } from "../actions";
import type { Project } from "../types";

const OPTIONS = [
  { value: "", label: "Automatisch", text: "Bei strenger Datenrichtlinie nur Claude Code, sonst das erste angemeldete Abo mit freiem Kontingent; ist keines frei, die Modelle der Plattform. Ein lokales Modell nur, wenn du es wählst." },
  { value: "claude", label: "Claude Code", text: "Über dein Claude-Abo." },
  { value: "codex", label: "Codex", text: "Über dein ChatGPT-Abo." },
  { value: "copilot", label: "GitHub Copilot", text: "Über dein Copilot-Abo." },
  { value: "zai", label: "Z.ai GLM", text: "Über deinen GLM Coding Plan, mit Claude Code. Nicht bei strenger Datenrichtlinie: Z.ai darf Inhalte auswerten." },
  { value: "ollama", label: "Ollama (lokal)", text: "Ein Modell auf dem Rechner selbst, mit Claude Code. Der Code verlässt den Rechner nicht." },
  { value: "lmstudio", label: "LM Studio (lokal)", text: "Ein Modell auf dem Rechner selbst, mit Claude Code. Der Code verlässt den Rechner nicht." },
  { value: "platform", label: "Plattform-Modelle", text: "Die Modelle der Plattform (Modus, Mindestqualität und Datenrichtlinie wie in der Cloud), mit Claude Code auf deinem Rechner. Ohne Abo." },
] as const;

/** Whose plan implements this project on the owner's machines (ADR 0052). Only the owner changes it. */
export function CoderForm({ project }: { project: Project }) {
  return (
    <form action={setCoder} className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <input type="hidden" name="projectId" value={project.id} />
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm text-muted-foreground">Welches CLI setzt Tickets auf deinen Rechnern um?</legend>
        {OPTIONS.map((option) => (
          <label key={option.value} className="flex items-start gap-3 text-sm">
            <input type="radio" name="coder" value={option.value} defaultChecked={(project.coder ?? "") === option.value} className="mt-1 size-4" />
            <span>
              <span className="font-medium">{option.label}</span>
              <span className="block text-muted-foreground">{option.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-muted-foreground">
        Deine Wahl ist fest: Ist das CLI nicht angemeldet oder sein Kontingent leer, übernimmt der Cloud-Entwickler und kein anderes Abo. Ob ein Anbieter Inhalte auswertet, legst du in deinem Konto dort fest.
      </p>
      <Button type="submit" className="self-start">
        CLI speichern
      </Button>
    </form>
  );
}
