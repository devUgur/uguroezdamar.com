"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronsUpDownIcon, FolderGit2Icon, LayersIcon } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@ugur/ui";
import { projectFile, projectOfPath, requestScope, scopeInAddress, settingsFor } from "@/src/lib/scope";
import { levelOf } from "@/src/lib/settingsMenu";
import { textLink } from "@/src/ui/parts";

export interface ScopeProject {
  id: string;
  name: string;
}

interface ScopeBarProps {
  projects: ScopeProject[];
  pathname: string;
  /** The query of the page, without the question mark. */
  search: string;
}

/** The radio group needs a string; this one stands for the firm. */
const FIRM = "__firm";

/** What the page shows, in one sentence: the head of every page of the settings says it (structure plan 3.5). */
export function scopeLine(level: "project" | "firm", project: ScopeProject | null, own: boolean): string {
  if (own) return "Die Akte dieses Projekts: alles, was es betrifft, an einem Ort.";
  if (level === "firm") return project ? `Diese Seite gilt für die ganze Firma, auch für „${project.name}“.` : "Diese Seite gilt für die ganze Firma.";
  return project ? `Diese Seite zeigt nur „${project.name}“.` : "Diese Seite zeigt alle Projekte.";
}

/**
 * The scope at the head of the settings: the firm or one project, the same choice as in the office. It says whether
 * the page below narrows to the project or shows the whole firm, and leads to the project's file with one click.
 */
export function ScopeBar({ projects, pathname, search }: ScopeBarProps) {
  const router = useRouter();
  const named = scopeInAddress(pathname, new URLSearchParams(search));
  const project = projects.find((entry) => entry.id === named) ?? null;
  const own = projectOfPath(pathname) !== null;
  const level = levelOf(pathname);
  const Icon = project ? FolderGit2Icon : LayersIcon;
  const pick = (value: string) => {
    const next = value === FIRM ? null : value;
    // The office owns the scope and moves the page along; without an office beneath, the address carries it.
    if (!requestScope(next)) router.push(settingsFor(pathname, search, next));
  };

  return (
    <div className="mx-auto mb-6 flex w-full max-w-5xl min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border/60 bg-card/60 px-3 py-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" aria-label={`Bereich: ${project?.name ?? "Firma"}. Wechseln`} className="max-w-full">
            <Icon />
            <span className="truncate">{project?.name ?? "Firma"}</span>
            <ChevronsUpDownIcon className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuRadioGroup value={project?.id ?? FIRM} onValueChange={pick}>
            <DropdownMenuRadioItem value={FIRM}>
              Firma
              <span className="ml-auto text-xs text-muted-foreground">alle Projekte</span>
            </DropdownMenuRadioItem>
            {projects.length ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Projekte</DropdownMenuLabel>
                {projects.map((entry) => (
                  <DropdownMenuRadioItem key={entry.id} value={entry.id}>
                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                  </DropdownMenuRadioItem>
                ))}
              </>
            ) : null}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <p className="min-w-0 flex-1 text-xs text-muted-foreground">{scopeLine(level, project, own)}</p>
      {project && !own ? (
        <Link href={projectFile(project.id)} className={`${textLink} text-xs`}>
          Projektakte
        </Link>
      ) : null}
    </div>
  );
}
