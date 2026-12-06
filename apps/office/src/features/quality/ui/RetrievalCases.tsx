import { cn } from "@ugur/core";
import { Input, Textarea } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { listBox, Nothing, selectField } from "@/src/ui/parts";
import { addRetrievalCase, decideRetrievalCase, removeRetrievalCase } from "../actions";
import type { Retrieval, RetrievalCase } from "../types";

const label = "flex flex-col gap-1 text-sm";
const shown = (source: string) => source.replace(/^file:/, "");

/** The sources of a question; one the index does not hold can never be found, and says so. */
function Sources({ entry }: { entry: RetrievalCase }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs">
      {entry.expected.map(({ source, indexed }) => (
        <li key={source} className={cn(!indexed && "text-muted-foreground")}>
          {shown(source)}
          {indexed ? null : <span className="font-sans"> (nicht im Index)</span>}
        </li>
      ))}
    </ul>
  );
}

/** A proposal from a real run: the owner confirms it, with the sources as he corrects them, or rejects it. */
function Proposal({ entry, project, canManage }: { entry: RetrievalCase; project: string; canManage: boolean }) {
  return (
    <li className="flex flex-col gap-2 p-3 text-sm">
      <span className="font-medium">{entry.question}</span>
      <span className="text-xs text-muted-foreground">{project} · {entry.origin === "run" ? "aus einem Lauf: nach dieser Suche las der Agent noch diese Dateien" : "Vorschlag zum Prüfen: stimmen die Quellen?"}</span>
      {canManage ? (
        <ActionForm action={decideRetrievalCase} values={{ caseId: entry.id }} className="flex flex-col gap-2">
          <label className={label}>
            <span className="sr-only">Quellen, die gefunden werden müssen</span>
            <Textarea name="expected" rows={Math.min(entry.expected.length + 1, 6)} defaultValue={entry.expected.map(({ source }) => shown(source)).join("\n")} className="font-mono text-xs" />
          </label>
          <span className="flex gap-1">
            <Submit name="status" value="confirmed" variant="outline">
              Bestätigen
            </Submit>
            <Submit name="status" value="rejected" variant="ghost">
              Verwerfen
            </Submit>
          </span>
        </ActionForm>
      ) : (
        <Sources entry={entry} />
      )}
    </li>
  );
}

/** The questions of the retrieval collection: proposals to decide, confirmed questions, and a form for new ones. */
export function RetrievalCases({ retrieval, projects, canManage }: { retrieval: Retrieval; projects: Record<string, string>; canManage: boolean }) {
  const project = (id: string) => projects[id] ?? id;
  const proposals = retrieval.cases.filter((entry) => entry.status === "proposed");
  const confirmed = retrieval.cases.filter((entry) => entry.status === "confirmed");
  return (
    <>
      {proposals.length ? (
        <ul className={listBox} aria-label="Vorschläge aus Läufen">
          {proposals.map((entry) => (
            <Proposal key={entry.id} entry={entry} project={project(entry.projectId)} canManage={canManage} />
          ))}
        </ul>
      ) : null}
      {confirmed.length ? (
        <ul className={listBox} aria-label="Bestätigte Fragen">
          {confirmed.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 p-3 text-sm">
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span>{entry.question}</span>
                <span className="text-xs text-muted-foreground">{[project(entry.projectId), entry.origin === "run" ? "aus einem Lauf" : "von dir"].join(" · ")}</span>
                <Sources entry={entry} />
              </span>
              {canManage ? (
                <ActionForm action={removeRetrievalCase} values={{ caseId: entry.id }}>
                  <Submit variant="ghost" confirm="Wirklich entfernen?">
                    Entfernen
                  </Submit>
                </ActionForm>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <Nothing>Noch keine bestätigte Frage. Bestätige einen Vorschlag oder lege unten eine an.</Nothing>
      )}
      {canManage ? (
        <details className="rounded-lg border border-border/60 bg-card/60">
          <summary className="cursor-pointer px-4 py-2.5 text-sm">Frage selbst anlegen</summary>
          <ActionForm action={addRetrievalCase} clear className="flex flex-col gap-3 border-t border-border/60 p-4">
            <label className={label}>
              Projekt
              <select name="projectId" required className={selectField} defaultValue="">
                <option value="" disabled>
                  wählen
                </option>
                {Object.entries(projects).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Frage, wie ein Agent sie stellen würde
              <Input name="question" required maxLength={300} className="h-9" />
            </label>
            <label className={label}>
              Quellen, die gefunden werden müssen
              <Textarea name="expected" rows={3} required placeholder={"docs/architecture/decisions/0040-platform-core-and-providers.md\napps/api/src/platform/ports.ts"} className="font-mono text-xs" />
              <span className="text-xs text-muted-foreground">Ein Pfad im Repository oder task:&lt;id&gt; je Zeile.</span>
            </label>
            <Submit variant="outline">Anlegen</Submit>
          </ActionForm>
        </details>
      ) : null}
    </>
  );
}
