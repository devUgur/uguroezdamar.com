import { cn } from "@ugur/core";
import { Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Block, Box, Nothing, selectField, Table } from "@/src/ui/parts";
import { proposeRetrievalCases, runRetrievalRound } from "../actions";
import type { Retrieval } from "../types";
import { RetrievalCases } from "./RetrievalCases";
import { SearchSwitches } from "./SearchSwitches";

const percent = (value: number | null) => (value === null ? "–" : `${Math.round(value * 100)} %`);
const decimal = (value: number | null) => (value === null ? "–" : value.toLocaleString("de-DE", { maximumFractionDigits: 2 }));
const when = (seconds: number) => new Date(seconds * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
const label = "flex flex-col gap-1 text-sm";
/** What a round ran with; rounds from before the switches say nothing. */
const switches = (features: Retrieval["rounds"][number]["features"] | undefined) =>
  features?.rerank === undefined ? null : [features.rerank ? "mit Reranker" : "ohne Reranker", features.context ? "mit Kontext" : "ohne Kontext"].join(", ");

/**
 * The retrieval collection on the quality page (knowledge plan, W1): questions with the sources the search must
 * find, and measurements of the search against them. Measuring costs one embedding per question and no model.
 */
export function RetrievalBlock({ retrieval, projects, canManage }: { retrieval: Retrieval; projects: Record<string, string>; canManage: boolean }) {
  const project = (id: string) => projects[id] ?? id;
  const confirmed = retrieval.cases.filter((entry) => entry.status === "confirmed");
  const measurable = [...new Set(confirmed.map((entry) => entry.projectId))];
  return (
    <>
      <Block
        title={`Abrufsammlung (${retrieval.cases.length} Fragen)`}
        hint={`Findet die Wissenssuche, was die Agenten brauchen? Jede Frage nennt die Quellen, die unter den ersten ${retrieval.topK} Treffern sein müssen. Vorschläge kommen einmal am Tag aus echten Läufen: eine Suche, nach der ein Agent doch noch Dateien lesen musste. Sie zählen erst, wenn du sie bestätigst. Höchstens ${retrieval.limit} je Projekt.`}
      >
        {canManage ? (
          <ActionForm action={proposeRetrievalCases} className="flex flex-wrap items-end gap-3">
            <label className={label}>
              Projekt
              <select name="projectId" required className={selectField} defaultValue={Object.keys(projects)[0] ?? ""}>
                {Object.entries(projects).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <Submit variant="outline">Jetzt aus den Läufen vorschlagen</Submit>
          </ActionForm>
        ) : null}
        <RetrievalCases retrieval={retrieval} projects={projects} canManage={canManage} />
      </Block>

      <Block title="Messungen der Suche" hint={`Recall@${retrieval.topK}: Anteil der erwarteten Quellen unter den ersten ${retrieval.topK} Treffern. MRR: 1 durch den Rang des ersten richtigen Treffers, gemittelt. Ein neuer Baustein der Suche bleibt nur, wenn er diese Zahlen hebt. Mit Reranker zeigt jede Messung auch die Zahlen ohne ihn; Kontext je Abschnitt misst du vor und nach dem Einschalten.`}>
        {retrieval.features ? <SearchSwitches features={retrieval.features} projects={projects} canManage={canManage} /> : null}
        {canManage ? (
          <Box>
            {measurable.length ? (
              <ActionForm action={runRetrievalRound} clear className="flex flex-wrap items-end gap-3">
                <label className={label}>
                  Projekt
                  <select name="projectId" required className={selectField} defaultValue={measurable[0]}>
                    {measurable.map((id) => (
                      <option key={id} value={id}>
                        {project(id)} ({confirmed.filter((entry) => entry.projectId === id).length} Fragen)
                      </option>
                    ))}
                  </select>
                </label>
                <label className={cn(label, "min-w-48 flex-1")}>
                  Bezeichnung
                  <Input name="label" maxLength={40} placeholder="was du vergleichst, z. B. Ausgangswert oder Reranker" className="h-9" />
                </label>
                <Submit>Jetzt messen</Submit>
              </ActionForm>
            ) : (
              <p className="text-sm text-muted-foreground">Eine Messung braucht mindestens eine bestätigte Frage.</p>
            )}
          </Box>
        ) : null}
        {retrieval.rounds.length ? (
          retrieval.rounds.map((round) => (
            <details key={round.id} className="rounded-lg border border-border/60 bg-card/60">
              <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                <span className="font-medium">{round.label}</span>
                <span className="text-xs text-muted-foreground">
                  {[project(round.projectId), when(round.createdAt), `${round.cases} Fragen`, round.withVectors ? `${round.withVectors} mit Vektoren` : "nur Volltext", switches(round.features)].filter(Boolean).join(" · ")}
                </span>
                <span className="ml-auto flex flex-col items-end tabular-nums">
                  <span>
                    Recall@{retrieval.topK} {percent(round.recallAt8)} · MRR {decimal(round.mrr)} · {round.meanMs ?? "–"} ms
                  </span>
                  {typeof round.recallFused === "number" ? (
                    <span className="text-xs text-muted-foreground">
                      ohne Reranker: Recall@{retrieval.topK} {percent(round.recallFused)} · MRR {decimal(round.mrrFused)}
                    </span>
                  ) : null}
                </span>
              </summary>
              <div className="border-t border-border/60 p-4">
                <Table caption={`Ergebnisse der Messung ${round.label}`} columns={[{ label: "Frage" }, { label: "Gefunden", right: true }, { label: "Rang", right: true }, ...(typeof round.recallFused === "number" ? [{ label: "ohne Reranker", right: true }] : []), { label: "Fehlt" }]}>
                  {round.results.map((result) => (
                    <tr key={result.caseId}>
                      <td>{result.question}</td>
                      <td className="text-right tabular-nums">{percent(result.recall)}</td>
                      <td className={cn("text-right tabular-nums", result.rank === null && "text-muted-foreground")}>{result.rank ?? "–"}</td>
                      {typeof round.recallFused === "number" ? <td className="text-right tabular-nums text-muted-foreground">{result.fusedRank ?? "–"}</td> : null}
                      <td className="font-mono text-xs text-muted-foreground">{result.missed.map((source) => source.replace(/^file:/, "")).join(", ") || "–"}</td>
                    </tr>
                  ))}
                </Table>
              </div>
            </details>
          ))
        ) : (
          <Nothing>Noch keine Messung.</Nothing>
        )}
      </Block>
    </>
  );
}
