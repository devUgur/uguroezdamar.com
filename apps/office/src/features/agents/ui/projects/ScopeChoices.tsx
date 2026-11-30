"use client";

import { FolderGit2Icon, LayersIcon, LockIcon } from "lucide-react";
import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator } from "@ugur/ui";
import type { OfficeScope, ThreadProject } from "../../types";
import { ProjectDot } from "./marks";

/** The radio group needs a string; this one stands for the company level. */
const COMPANY = "__company";

interface ScopeChoicesProps {
  projects: ThreadProject[];
  scope: OfficeScope;
  onChange: (scope: OfficeScope) => void;
  /** Opens all repositories. */
  onManage: () => void;
}

/** What a scope menu offers: the whole company, one project, and the way to manage them. */
export function ScopeChoices({ projects, scope, onChange, onManage }: ScopeChoicesProps) {
  return (
    <>
      <DropdownMenuRadioGroup value={scope ?? COMPANY} onValueChange={(value) => onChange(value === COMPANY ? null : value)}>
        <DropdownMenuRadioItem value={COMPANY}>
          <LayersIcon />
          Firma
          <span className="ml-auto text-xs text-muted-foreground">alle Projekte</span>
        </DropdownMenuRadioItem>
        {projects.length ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Projekte</DropdownMenuLabel>
            {projects.map((entry) => (
              <DropdownMenuRadioItem key={entry.id} value={entry.id}>
                <ProjectDot id={entry.id} />
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                {entry.visibility === "private" ? <LockIcon aria-label="privat" className="size-3.5 text-muted-foreground" /> : null}
              </DropdownMenuRadioItem>
            ))}
          </>
        ) : null}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem onSelect={onManage}>
          <FolderGit2Icon />
          Projekte & Repositories …
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </>
  );
}
