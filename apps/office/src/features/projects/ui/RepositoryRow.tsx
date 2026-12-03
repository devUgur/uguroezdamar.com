import { LockIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Badge } from "@ugur/ui";
import { ActionForm, InstantSelect, Submit } from "@/src/ui/ActionForm";
import { selectField } from "@/src/ui/parts";
import { detachRepository, setRepositoryRole } from "../repository-actions";
import { ROLE_LABELS, type ProjectRepository } from "../types";

interface RepositoryRowProps {
  projectId: string;
  repository: ProjectRepository;
  canManage: boolean;
}

/** One repository of a project: where it is on GitHub, what it is for, and whether the agents write there. */
export function RepositoryRow({ projectId, repository, canManage }: RepositoryRowProps) {
  const values = { projectId, repositoryId: repository.id };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-60">
        <p className="flex items-center gap-2 text-sm">
          <a href={`https://github.com/${repository.repo}`} target="_blank" rel="noreferrer" className="truncate font-mono underline-offset-4 hover:underline">
            {repository.repo}
          </a>
          {repository.visibility === "private" ? <LockIcon aria-label="privat" className="size-3.5 shrink-0 text-muted-foreground" /> : null}
          {repository.primary ? <Badge>primär</Badge> : null}
          {!canManage && repository.role ? <Badge variant="outline">{ROLE_LABELS[repository.role]}</Badge> : null}
        </p>
        <p className="text-xs text-muted-foreground">
          Branch <span className="font-mono">{repository.defaultBranch}</span> ·{" "}
          {repository.primary ? "Hier arbeiten die Agenten: eigene Branches, Pull Requests." : "Zugeordnet; die Agenten schreiben hier noch nicht."}
        </p>
      </div>
      {canManage ? (
        <div className="flex items-center gap-2">
          <ActionForm action={setRepositoryRole} values={values}>
            <InstantSelect key={repository.role ?? ""} name="role" defaultValue={repository.role ?? ""} aria-label={`Rolle von ${repository.repo}`} className={cn(selectField, "w-40")}>
              <option value="">Ohne Rolle</option>
              {Object.entries(ROLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </InstantSelect>
          </ActionForm>
          {repository.primary ? null : (
            <ActionForm action={detachRepository} values={values}>
              <Submit variant="ghost" confirm="Wirklich lösen?">
                Lösen
              </Submit>
            </ActionForm>
          )}
        </div>
      ) : null}
    </li>
  );
}
