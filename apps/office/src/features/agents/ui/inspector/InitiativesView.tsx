import { cn } from "@ugur/core";
import { Button } from "@ugur/ui";
import type { OfficeInitiative, OfficeScope, ThreadProject } from "../../types";
import { phaseOf } from "../initiatives/phase";
import { Panel } from "./frame";
import type { Selection } from "./selection";

interface InitiativesViewProps {
  scope: OfficeScope;
  initiatives: OfficeInitiative[];
  projects: ThreadProject[];
  onSelect: (selection: Selection) => void;
  onBack: () => void;
}

/** The wishes Ugur gave the team (ADR 0041): where each planning stands, and the way to a new one. */
export function InitiativesView({ scope, initiatives, projects, onSelect, onBack }: InitiativesViewProps) {
  const visible = initiatives.filter((initiative) => scope === null || initiative.projectId === scope);
  const names = new Map(projects.map((project) => [project.id, project.name]));
  return (
    <Panel title="Vorhaben" kicker={scope ? (names.get(scope) ?? scope) : "alle Projekte"} onBack={onBack}>
      <Button type="button" className="self-start" onClick={() => onSelect({ kind: "new-initiative" })}>
        Neues Vorhaben
      </Button>
      {visible.length ? (
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
          {visible.map((initiative) => {
            const phase = phaseOf(initiative);
            return (
              <li key={initiative.id}>
                <button type="button" onClick={() => onSelect({ kind: "initiative", id: initiative.id })} className="flex w-full flex-col gap-0.5 px-3 py-2.5 text-left transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <span className="text-sm">{initiative.title}</span>
                  <span className={cn("text-xs", phase.needsOwner ? "text-destructive" : "text-muted-foreground")}>
                    {phase.text}
                    {scope ? "" : ` · ${names.get(initiative.projectId) ?? initiative.projectId}`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Beschreibe, was entstehen soll. Das Team stellt Rückfragen, plant Architektur und Backlog und schlägt einen Sprint vor.</p>
      )}
    </Panel>
  );
}
