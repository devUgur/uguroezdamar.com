"use client";

import { memo } from "react";
import { cn } from "@ugur/core";
import { ChevronDownIcon, LayersIcon } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@ugur/ui";
import type { ThreadProject } from "../../types";
import { ProjectDot } from "./marks";
import { ScopeChoices } from "./ScopeChoices";
import { useScopeSwitch } from "./useScopeSwitch";

interface ScopeSwitchProps {
  projects: ThreadProject[];
  /** In the bar it names the place; in the input it is a quiet chip that says where the message goes. */
  look: "title" | "chip";
}

/** The project one works in, and the menu to change it. */
export const ScopeSwitch = memo(function ScopeSwitch({ projects, look }: ScopeSwitchProps) {
  const { scope, project, change, manage } = useScopeSwitch(projects);
  const name = project?.name ?? "Firma";
  const chip = look === "chip";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={chip ? `Nachricht gilt für: ${name}` : `Bereich: ${name}`}
          title={project ? (project.repo ?? "Projekt ohne Repository") : "Alle Projekte. Für Arbeit am Code ein Projekt wählen."}
          className={cn("min-w-0 shrink gap-1.5", chip ? "h-9 rounded-xl px-2 text-muted-foreground" : "px-1.5")}
        >
          {project ? <ProjectDot id={project.id} /> : <LayersIcon />}
          <span className={cn("truncate", chip ? "hidden max-w-28 text-xs sm:inline" : "hidden font-serif text-base @md:inline")}>{name}</span>
          <ChevronDownIcon className={cn("text-muted-foreground", !chip && "hidden @md:block")} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side={chip ? "top" : "bottom"} sideOffset={8} className="max-h-96 w-72 overflow-y-auto">
        <ScopeChoices projects={projects} scope={scope} onChange={change} onManage={manage} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
