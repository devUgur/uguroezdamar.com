import Link from "next/link";
import { cn } from "@ugur/core";
import { projectFile } from "@/src/lib/scope";
import type { ProjectTab } from "../queries";

const LABELS: Record<ProjectTab, string> = {
  overview: "Übersicht",
  apps: "Apps und Umgebungen",
  variables: "Variablen",
  connections: "Verbindungen",
  work: "Arbeit",
  knowledge: "Wissen",
  settings: "Einstellungen",
};

interface ProjectTabsProps {
  projectId: string;
  active: ProjectTab;
  /** Small numbers beside a tab, e.g. how many repositories. */
  counts?: Partial<Record<ProjectTab, number>>;
}

/** The parts of a project's file as links (`?tab=`), so every part has its own address and works without JavaScript. */
export function ProjectTabs({ projectId, active, counts = {} }: ProjectTabsProps) {
  return (
    <nav aria-label="Teile des Projekts" className="-mt-4 overflow-x-auto border-b border-border/60 [scrollbar-width:none]">
      <ul className="flex min-w-max gap-1">
        {(Object.keys(LABELS) as ProjectTab[]).map((tab) => {
          const current = tab === active;
          return (
            <li key={tab}>
              <Link
                href={projectFile(projectId, tab === "overview" ? undefined : tab)}
                aria-current={current ? "page" : undefined}
                scroll={false}
                className={cn(
                  "-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  current ? "border-foreground font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {LABELS[tab]}
                {counts[tab] !== undefined ? <span className="font-mono text-xs text-muted-foreground">{counts[tab]}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
