import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { listBox } from "@/src/ui/parts";
import { moveProject } from "../actions";
import type { Project } from "../types";

/** The owner's order of the projects (PL7, SD7): when tickets compete for a place, the higher project goes first. */
export function ProjectRanking({ projects, canManage }: { projects: Project[]; canManage: boolean }) {
  return (
    <ol className={listBox}>
      {projects.map((project, index) => (
        <li key={project.id} className="flex items-center gap-3 px-4 py-2">
          <span className="w-6 font-mono text-xs text-muted-foreground">{project.rank ? `${index + 1}.` : "–"}</span>
          <span className="min-w-0 flex-1 truncate text-sm">{project.name}</span>
          {canManage ? (
            <span className="flex gap-1">
              <ActionForm action={moveProject} values={{ projectId: project.id, direction: "up" }}>
                <Submit size="icon" variant="ghost" disabled={index === 0} aria-label={`${project.name} nach oben`}>
                  <ArrowUpIcon className="size-4" />
                </Submit>
              </ActionForm>
              <ActionForm action={moveProject} values={{ projectId: project.id, direction: "down" }}>
                <Submit size="icon" variant="ghost" disabled={index === projects.length - 1} aria-label={`${project.name} nach unten`}>
                  <ArrowDownIcon className="size-4" />
                </Submit>
              </ActionForm>
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
