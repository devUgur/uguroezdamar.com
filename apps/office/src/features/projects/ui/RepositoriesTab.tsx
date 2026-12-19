import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Block, Labeled, listBox, Nothing, Notice, selectField } from "@/src/ui/parts";
import { attachRepository } from "../repository-actions";
import { ROLE_LABELS, type GithubRepository, type Part, type Project } from "../types";
import { RepositoryRow } from "./RepositoryRow";

interface RepositoriesTabProps {
  project: Project;
  /** What the GitHub connection shows; null for those who may not change anything. */
  connections: Part<GithubRepository[]> | null;
  canManage: boolean;
}

/** Repositories GitHub shows that belong to no project yet, grouped by account. */
function freeByOwner(repositories: GithubRepository[]): [string, GithubRepository[]][] {
  const groups = new Map<string, GithubRepository[]>();
  for (const repository of repositories) {
    if (repository.projectId || repository.archived) continue;
    groups.set(repository.owner, [...(groups.get(repository.owner) ?? []), repository]);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function Attach({ project, repositories }: { project: Project; repositories: GithubRepository[] }) {
  const groups = freeByOwner(repositories);
  if (!groups.length) return <Nothing>Alle Repositories, die die GitHub-Verbindung sieht, gehören schon zu einem Projekt.</Nothing>;
  return (
    <ActionForm action={attachRepository} values={{ projectId: project.id }} clear className="grid items-end gap-3 rounded-lg border border-border/60 bg-card/60 p-4 @2xl:grid-cols-[1fr_12rem_auto]" aria-label="Repository zuordnen">
      <Labeled label="Repository">
        <select name="repo" required defaultValue="" className={selectField}>
          <option value="" disabled>
            Auswählen …
          </option>
          {groups.map(([owner, list]) => (
            <optgroup key={owner} label={owner}>
              {list.map((repository) => (
                <option key={repository.fullName} value={repository.fullName}>
                  {repository.name}
                  {repository.private ? " (privat)" : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Labeled>
      <Labeled label="Rolle">
        <select name="role" defaultValue="" className={selectField}>
          <option value="">Ohne Rolle</option>
          {Object.entries(ROLE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Labeled>
      <Submit>Zuordnen</Submit>
    </ActionForm>
  );
}

/** Within Apps und Umgebungen: every repository of the project, its role, and the way to attach another (ADR 0064). */
export function RepositoriesTab({ project, connections, canManage }: RepositoriesTabProps) {
  return (
    <>
      <Block
        title={`Repositories (${project.repositories.length})`}
        hint="Ein Projekt kann aus mehreren Repositories bestehen, etwa Web, API und Mobile. Die Agenten arbeiten im primären; weitere sind zugeordnet und folgen mit Schritt P2 (Git je Repository)."
      >
        {project.repositories.length ? (
          <ul className={listBox}>
            {project.repositories.map((repository) => (
              <RepositoryRow key={repository.id} projectId={project.id} repository={repository} canManage={canManage} />
            ))}
          </ul>
        ) : (
          <Nothing>Noch kein Repository. Das erste wird das primäre: Dort arbeiten die Agenten.</Nothing>
        )}
      </Block>
      {canManage ? (
        <Block title="Repository zuordnen" hint="Alles, was die GitHub-Verbindung sieht und noch keinem Projekt gehört. Auf GitHub ändert sich dabei nichts.">
          {connections?.error ? <Notice tone="error">{connections.error}</Notice> : connections?.value ? <Attach project={project} repositories={connections.value} /> : null}
        </Block>
      ) : null}
    </>
  );
}
