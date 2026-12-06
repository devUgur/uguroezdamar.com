"use client";

import { useTransition } from "react";
import { ArchiveIcon, EllipsisIcon } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  toast,
} from "@ugur/ui";
import { chooseProject } from "../../actions";
import type { ThreadProject } from "../../types";
import { ProjectDot } from "../projects/marks";

/** The radio value that stands for the company level (no repository). */
const COMPANY = "__company";

interface ThreadMenuProps {
  threadId: string;
  /** null: the company level. */
  projectId: string | null;
  /** Where it may move; empty where the office has set the scope by navigation. */
  projects: ThreadProject[];
  /** The agent is working: the scope cannot change underneath it. */
  busy: boolean;
  onChanged: () => void;
  onArchive?: () => void;
  archiving?: boolean;
}

/**
 * What one does with a conversation besides writing in it, behind one button: where it works (the whole company without a
 * repository, or one project) and putting it away. New projects are added under Projekte.
 */
export function ThreadMenu({ threadId, projectId, projects, busy, onChanged, onArchive, archiving = false }: ThreadMenuProps) {
  const [moving, startMove] = useTransition();
  if (!projects.length && !onArchive) return null;

  function move(next: string) {
    startMove(async () => {
      const result = await chooseProject(threadId, next === COMPANY ? null : next);
      if (!result.ok) toast.error(result.error ?? "Bereich konnte nicht gewechselt werden.");
      else {
        if (result.message) toast.message(result.message);
        onChanged();
      }
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Mehr zu diesem Gespräch" title="Mehr">
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {projects.length ? (
          <>
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Arbeitet in</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={projectId ?? COMPANY} onValueChange={move}>
              <DropdownMenuRadioItem value={COMPANY} disabled={busy || moving}>
                <ProjectDot id={null} className="size-2" />
                Ganze Firma, ohne Repository
              </DropdownMenuRadioItem>
              {projects.map((project) => (
                <DropdownMenuRadioItem key={project.id} value={project.id} disabled={busy || moving}>
                  <ProjectDot id={project.id} className="size-2" />
                  <span className="truncate">{project.name}</span>
                  {project.visibility === "private" ? <span className="ml-auto text-xs text-muted-foreground">privat</span> : null}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
        {projects.length && onArchive ? <DropdownMenuSeparator /> : null}
        {onArchive ? (
          <DropdownMenuItem disabled={archiving} onSelect={onArchive}>
            <ArchiveIcon />
            Archivieren
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
