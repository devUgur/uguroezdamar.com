import Link from "next/link";
import { cn } from "@ugur/core";
import { Input, Textarea } from "@ugur/ui";
import { chatHref } from "@/src/lib/place";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Block, Box, Nothing, selectField, Table, textLink } from "@/src/ui/parts";
import { closeRound, createCase, removeCase, startRound, toggleCase } from "../actions";
import type { CaseResult, Regression } from "../types";
import { SkillChecks } from "./SkillChecks";

const OUTCOME: Record<CaseResult["outcome"], string> = { accepted: "im ersten Anlauf bestanden", rework: "zurückgegeben", owner: "an dich übergeben", failed: "gescheitert", open: "läuft noch" };
const percent = (value: number | null) => (value === null ? "–" : `${Math.round(value * 100)} %`);
const usd = (value: number) => `${value.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} $`;
const when = (seconds: number) => new Date(seconds * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
const decimal = (value: number | null) => (value === null ? "–" : value.toLocaleString("de-DE", { maximumFractionDigits: 1 }));
const label = "flex flex-col gap-1 text-sm";

/**
 * The regression collection on the quality page: the cases, the rounds with what became of each case, and the two
 * actions that cost something or change something outside: starting a round and closing it.
 */
export function RegressionBlock({ regression, projects, canManage }: { regression: Regression; projects: Record<string, string>; canManage: boolean }) {
  const { cases, rounds } = regression;
  const project = (id: string) => projects[id] ?? id;
  const withCases = [...new Set(cases.filter((entry) => entry.active).map((entry) => entry.projectId))];
  return (
    <>
      <Block
        title={`Regressionssammlung (${cases.length} von ${regression.limit})`}
        hint="Aufgaben aus echter Arbeit, die sich wiederholen lassen: Jede beginnt immer beim selben Commit und wird nie gemergt. Eine Runde lässt alle aktiven Aufgaben eines Projekts einmal durch dasselbe Team laufen. So zeigt sich, ob ein anderes Modell, ein geänderter Prompt oder ein neuer Skill besser ist. Am besten in einem Repository, an dem sonst nicht gearbeitet wird."
      >
        {cases.length ? (
          <Table caption="Aufgaben der Regressionssammlung" columns={[{ label: "Aufgabe" }, { label: "Projekt" }, { label: "Ausgangsstand" }, { label: "Stand" }, { label: "" }]}>
            {cases.map((entry) => (
              <tr key={entry.id}>
                <td>
                  <span className={cn(!entry.active && "text-muted-foreground")}>{entry.title}</span>
                  {entry.note ? <span className="block text-xs text-muted-foreground">{entry.note}</span> : null}
                </td>
                <td>{project(entry.projectId)}</td>
                <td className="font-mono text-xs">{entry.baseSha.slice(0, 7)}</td>
                <td>{entry.active ? "läuft mit" : "ruht"}</td>
                <td>
                  {canManage ? (
                    <span className="flex justify-end gap-1">
                      <ActionForm action={toggleCase} values={{ caseId: entry.id, active: entry.active ? "0" : "1" }}>
                        <Submit variant="ghost">{entry.active ? "Ruhen lassen" : "Wieder mitlaufen"}</Submit>
                      </ActionForm>
                      <ActionForm action={removeCase} values={{ caseId: entry.id }}>
                        <Submit variant="ghost" confirm="Wirklich entfernen?">
                          Entfernen
                        </Submit>
                      </ActionForm>
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Nothing>Noch keine Aufgabe. Übernimm oben unter „Was nicht durchging“ ein Ticket, oder lege unten eine an.</Nothing>
        )}
        {canManage ? (
          <details className="rounded-lg border border-border/60 bg-card/60">
            <summary className="cursor-pointer px-4 py-2.5 text-sm">Aufgabe selbst anlegen</summary>
            <ActionForm action={createCase} clear className="flex flex-col gap-3 border-t border-border/60 p-4">
              <div className="grid gap-3 @2xl:grid-cols-2">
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
                  Ausgangsstand (optional)
                  <Input name="baseSha" pattern="[0-9a-fA-F]{40}" placeholder="vollständiger Commit; leer: Stand von jetzt" className="h-9 font-mono text-xs" />
                </label>
              </div>
              <label className={label}>
                Titel
                <Input name="title" required maxLength={180} className="h-9" />
              </label>
              <label className={label}>
                Beschreibung
                <Textarea name="description" rows={3} />
              </label>
              <label className={label}>
                Abnahmekriterien
                <Textarea name="acceptance" rows={3} required placeholder="- eine prüfbare Bedingung je Zeile" />
                <span className="text-xs text-muted-foreground">Ohne sie kann die QA nicht entscheiden, und die Aufgabe misst nichts.</span>
              </label>
              <Submit variant="outline">Anlegen</Submit>
            </ActionForm>
          </details>
        ) : null}
      </Block>

      <Block title="Runden" hint="Je Runde: wie viele Aufgaben im ersten Anlauf durch die QA kamen, wie viele am Ende, und was es gekostet hat. Eine Runde über das Abo steht mit 0 $. Werkzeuge und Dateien: Aufrufe und gelesene Dateien je Ticket in der Cloud; sie sollen sinken, wenn die Suche besser wird. Auf einem Rechner liest das CLI selbst, dort steht –.">
        {canManage ? (
          <Box>
            {withCases.length ? (
              <ActionForm action={startRound} clear className="flex flex-wrap items-end gap-3">
                <label className={label}>
                  Projekt
                  <select name="projectId" required className={selectField} defaultValue={withCases[0]}>
                    {withCases.map((id) => (
                      <option key={id} value={id}>
                        {project(id)} ({cases.filter((entry) => entry.active && entry.projectId === id).length} Aufgaben)
                      </option>
                    ))}
                  </select>
                </label>
                <label className={cn(label, "min-w-48 flex-1")}>
                  Bezeichnung
                  <Input name="label" maxLength={40} placeholder="was du vergleichst, z. B. Sonnet 5.5 oder neuer Prompt" className="h-9" />
                </label>
                {regression.skills?.length ? (
                  <label className={label}>
                    Ohne Skill
                    <select name="without" className={selectField} defaultValue="">
                      <option value="">alle Skills an</option>
                      {regression.skills.map((skill) => (
                        <option key={skill.id} value={skill.id}>
                          {skill.id}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <Submit confirm="Kostet Geld oder Kontingent. Starten?">Runde starten</Submit>
              </ActionForm>
            ) : (
              <p className="text-sm text-muted-foreground">Eine Runde braucht mindestens eine aktive Aufgabe.</p>
            )}
          </Box>
        ) : null}
        {rounds.length ? (
          rounds.map((round) => (
            <details key={round.id} open={round.status === "running"} className="rounded-lg border border-border/60 bg-card/60">
              <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                <span className="font-medium">{round.label}</span>
                <span className="text-xs text-muted-foreground">
                  {[project(round.projectId), when(round.createdAt), round.status === "running" ? "läuft" : "abgeschlossen", ...(round.withoutSkills?.length ? [`ohne ${round.withoutSkills.join(", ")}`] : [])].join(" · ")}
                </span>
                <span className="ml-auto tabular-nums">
                  im ersten Anlauf {percent(round.firstPass)} · am Ende {percent(round.finalPass)} · {usd(round.costUsd)}
                  {round.meanToolCalls == null ? null : ` · Ø ${decimal(round.meanToolCalls)} Werkzeuge, ${decimal(round.meanFilesRead ?? null)} Dateien`}
                  {round.meanTokens == null ? null : ` · Ø ${round.meanTokens.toLocaleString("de-DE")} Tokens`}
                </span>
              </summary>
              <div className="flex flex-col gap-3 border-t border-border/60 p-4">
                <Table caption={`Ergebnisse der Runde ${round.label}`} columns={[{ label: "Aufgabe" }, { label: "Ergebnis" }, { label: "Am Ende" }, { label: "Durchgänge", right: true }, { label: "Modell" }, { label: "Wo" }, { label: "Kosten", right: true }, { label: "Dauer", right: true }, { label: "Werkzeuge", right: true }, { label: "Dateien", right: true }, { label: "Gelesene Skills" }]}>
                  {round.results.map((result) => (
                    <tr key={result.caseId}>
                      <td>
                        {result.threadId ? (
                          <Link href={chatHref(result.threadId, round.projectId)} className={textLink}>
                            {result.title}
                          </Link>
                        ) : (
                          result.title
                        )}
                      </td>
                      <td className={cn(result.outcome === "failed" && "text-destructive", result.outcome === "open" && "text-muted-foreground")}>{OUTCOME[result.outcome]}</td>
                      <td>{result.outcome === "open" ? "–" : result.passed ? "bestanden" : "nicht bestanden"}</td>
                      <td className="text-right tabular-nums">{result.attempts}</td>
                      <td className="font-mono text-xs">{result.model ?? "–"}</td>
                      <td>{result.place === "machine" ? "Rechner" : result.place === "cloud" ? "Cloud" : "–"}</td>
                      <td className="text-right tabular-nums">{usd(result.costUsd)}</td>
                      <td className="text-right tabular-nums">{result.minutes === null ? "–" : `${result.minutes.toLocaleString("de-DE")} min`}</td>
                      <td className="text-right tabular-nums">{result.toolCalls ?? "–"}</td>
                      <td className="text-right tabular-nums">{result.filesRead ?? "–"}</td>
                      <td className="text-xs">{result.skillReads?.join(", ") || "–"}</td>
                    </tr>
                  ))}
                </Table>
                {canManage && round.status === "running" ? (
                  <ActionForm action={closeRound} values={{ roundId: round.id }}>
                    <Submit variant="outline" confirm="Bricht ab, was noch läuft. Abschließen?">
                      Runde abschließen und aufräumen
                    </Submit>
                  </ActionForm>
                ) : null}
              </div>
            </details>
          ))
        ) : (
          <Nothing>Noch keine Runde.</Nothing>
        )}
      </Block>
      <SkillChecks regression={regression} project={project} />
    </>
  );
}
