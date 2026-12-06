import Link from "next/link";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Labeled, listBox, Nothing, selectField, textLink } from "@/src/ui/parts";
import { changeProjectGroups } from "../../variable-actions";
import type { AttachedGroup, VariableGroup } from "../../variable-types";

interface ProjectGroupsProps {
  projectId: string;
  attached: AttachedGroup[];
  /** Every group of the firm. */
  groups: VariableGroup[];
}

/** The shared groups a project includes, in the order they apply: a later one wins, and the project wins over all. */
export function ProjectGroups({ projectId, attached, groups }: ProjectGroupsProps) {
  const free = groups.filter((group) => !attached.some((entry) => entry.id === group.id));
  return (
    <div className="flex flex-col gap-3">
      {attached.length ? (
        <ol className={listBox}>
          {attached.map((group, index) => (
            <li key={group.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <span className="font-mono text-xs text-muted-foreground">{index + 1}</span>
              <div className="min-w-0 flex-1 basis-48">
                <p className="text-sm">
                  <Link href={`/settings/variables?group=${group.id}`} className="underline-offset-4 hover:underline">
                    {group.name}
                  </Link>
                </p>
                <p className="text-xs text-muted-foreground">
                  {group.variables} {group.variables === 1 ? "Variable" : "Variablen"}
                  {group.note ? ` · ${group.note}` : null}
                </p>
              </div>
              {index > 0 ? (
                <ActionForm action={changeProjectGroups} values={{ projectId, groupId: group.id, change: "up" }}>
                  <Submit variant="ghost">Nach oben</Submit>
                </ActionForm>
              ) : null}
              <ActionForm action={changeProjectGroups} values={{ projectId, groupId: group.id, change: "detach" }}>
                <Submit variant="ghost" confirm="Wirklich lösen?">
                  Lösen
                </Submit>
              </ActionForm>
            </li>
          ))}
        </ol>
      ) : (
        <Nothing>Keine Gruppe eingebunden. Eine Gruppe hält Werte, die mehrere Projekte brauchen, etwa die Zugänge zu Sentry.</Nothing>
      )}
      {free.length ? (
        <ActionForm action={changeProjectGroups} values={{ projectId, change: "attach" }} clear className="grid items-end gap-3 rounded-lg border border-border/60 bg-card/60 p-4 @2xl:grid-cols-[1fr_auto]" aria-label="Gruppe einbinden">
          <Labeled label="Gruppe">
            <select name="groupId" required defaultValue="" className={selectField}>
              <option value="" disabled>
                Auswählen …
              </option>
              {free.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name} ({group.variables})
                </option>
              ))}
            </select>
          </Labeled>
          <Submit>Einbinden</Submit>
        </ActionForm>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Gruppen anlegen und füllen:{" "}
        <Link href="/settings/variables" className={textLink}>
          Variablen-Gruppen
        </Link>
      </p>
    </div>
  );
}
