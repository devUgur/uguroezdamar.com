import { Badge } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { ago, when } from "@/src/lib/time";
import { deleteVariable, restoreVariable } from "../../variable-actions";
import { STAGE_LABELS, type SelectedVariable, type VariableOwner, type VariableVersion } from "../../variable-types";
import { Reveal } from "./Reveal";

type Entry = SelectedVariable["entries"][number];

function verdict(version: VariableVersion): string {
  if (version.current) return "aktuell";
  if (version.sameAsCurrent === null) return "nicht mehr lesbar";
  return version.sameAsCurrent ? "gleicher Wert wie aktuell" : "anderer Wert";
}

function Versions({ owner, entry }: { owner: VariableOwner; entry: Entry }) {
  const earlier = entry.versions.filter((version) => !version.current);
  if (!earlier.length) return <p className="text-xs text-muted-foreground">Noch keine frühere Fassung.</p>;
  const values = { ownerKind: owner.kind, ownerId: owner.id, name: entry.name, stage: entry.stage };
  return (
    <ul className="flex flex-col divide-y divide-border/60 border-t border-border/60" aria-label={`Frühere Fassungen von ${entry.name}, ${STAGE_LABELS[entry.stage]}`}>
      {earlier.map((version) => (
        <li key={version.version} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
          <p className="min-w-0 flex-1 basis-56 text-xs text-muted-foreground">
            <span className="font-mono text-foreground">Fassung {version.version}</span> · {verdict(version)} ·{" "}
            <time dateTime={new Date(version.createdAt * 1000).toISOString()} title={when(version.createdAt)}>
              {ago(version.createdAt)}
            </time>
            {version.createdBy ? ` · ${version.createdBy}` : null}
          </p>
          {version.sameAsCurrent === null ? null : (
            <>
              {version.kind === "secret" ? <Reveal owner={owner} name={entry.name} stage={entry.stage} version={version.version} /> : null}
              {version.sameAsCurrent ? null : (
                <ActionForm action={restoreVariable} values={{ ...values, version: version.version }}>
                  <Submit variant="ghost" confirm="Wirklich zurücksetzen?">
                    Wiederherstellen
                  </Submit>
                </ActionForm>
              )}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** One name opened: each value the owner holds for it, with reveal, delete and the versions kept (the last ten). */
export function VariableDetail({ owner, selected }: { owner: VariableOwner; selected: SelectedVariable }) {
  return (
    <ul className="flex flex-col gap-3">
      {selected.entries.map((entry) => (
        <li key={entry.stage} className="flex flex-col gap-3 rounded-lg border border-border/60 bg-card/60 p-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1 basis-60">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{STAGE_LABELS[entry.stage]}</span>
                <Badge variant="outline">{entry.kind === "plain" ? "offen lesbar" : "geheim"}</Badge>
                {entry.test ? <Badge variant="outline">Testwert</Badge> : null}
              </p>
              <p className="text-xs text-muted-foreground">
                Fassung {entry.version} · geändert{" "}
                <time dateTime={new Date(entry.updatedAt * 1000).toISOString()} title={when(entry.updatedAt)}>
                  {ago(entry.updatedAt)}
                </time>
                {entry.updatedBy ? ` von ${entry.updatedBy}` : null}
                {entry.note ? ` · ${entry.note}` : null}
              </p>
            </div>
            {entry.kind === "plain" && entry.value !== undefined ? (
              <code className="max-w-full min-w-0 truncate rounded-md bg-muted/60 px-2 py-1 font-mono text-xs" title={entry.value}>
                {entry.value}
              </code>
            ) : (
              <Reveal owner={owner} name={entry.name} stage={entry.stage} />
            )}
            <ActionForm action={deleteVariable} values={{ ownerKind: owner.kind, ownerId: owner.id, name: entry.name, stage: entry.stage }}>
              <Submit variant="ghost" confirm="Wirklich löschen?">
                Löschen
              </Submit>
            </ActionForm>
          </div>
          <Versions owner={owner} entry={entry} />
        </li>
      ))}
    </ul>
  );
}
