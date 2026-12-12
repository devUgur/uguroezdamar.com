import Link from "next/link";
import { cn } from "@ugur/core";
import { chatHref } from "@/src/lib/place";
import { Block, Nothing, Notice, Page, Table, textLink } from "@/src/ui/parts";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { adoptCase } from "../actions";
import type { Quality, Regression, Retrieval } from "../types";
import { RegressionBlock } from "./RegressionBlock";
import { RetrievalBlock } from "./RetrievalBlock";
import { ReworkBlock } from "./ReworkBlock";

interface QualityPageProps {
  quality: Quality | null;
  regression: Regression | null;
  retrieval: Retrieval | null;
  canManage: boolean;
  days: number;
  names: Record<string, string>;
  projects: Record<string, string>;
  error: string | null;
}

const SPANS = [7, 30, 90];
const OUTCOME: Record<string, string> = { rework: "von der QA zurückgegeben", owner: "an dich übergeben", failed: "gescheitert" };
const SCORER: Record<string, string> = { handoff: "Übergabe geschrieben", first_try: "im ersten Durchgang", delivery_evidence: "Pull Request, Commit, grüne Prüfung", qa_decided: "QA entscheidet mit Belegen" };

const percent = (value: number | null) => (value === null ? "–" : `${Math.round(value * 100)} %`);
const usd = (value: number | null) => (value === null ? "–" : `${value.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} $`);
const when = (seconds: number) => new Date(seconds * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });

/** /settings/quality: what became of the agents' work, by role, model and place, and what did not pass. */
export function QualityPage({ quality, regression, retrieval, canManage, days, names, projects, error }: QualityPageProps) {
  const name = (id: string) => names[id] ?? id;
  /** Tickets that already are a case: no second button for them. */
  const adopted = new Set((regression?.cases ?? []).map((entry) => entry.sourceTaskId));
  return (
    <Page
      title="Qualität"
      intro="Was aus der Arbeit der Agenten wurde, gemessen an echten Tickets. Kein Modell bewertet hier: Eine Umsetzung zählt danach, was die QA mit ihr gemacht hat. So zeigt sich, ob ein anderes Modell, ein geänderter Prompt oder ein neuer Skill die Arbeit besser macht."
      actions={
        <nav aria-label="Zeitraum" className="flex gap-1 text-sm">
          {SPANS.map((span) => (
            <Link key={span} href={`/settings/quality?days=${span}`} aria-current={span === days ? "page" : undefined} className={cn("rounded-md border border-border/60 px-2.5 py-1", span === days ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
              {span} Tage
            </Link>
          ))}
        </nav>
      }
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {quality ? (
        <>
          <Block title="Umsetzungen" hint="Je Mitarbeiter, Modell und Ort. „Im ersten Anlauf“: Anteil der entschiedenen Umsetzungen, die die QA ohne Nacharbeit durchließ. Offene sind noch nicht geprüft.">
            {quality.implementations.length ? (
              <Table caption="Umsetzungen je Mitarbeiter und Modell" columns={[{ label: "Wer" }, { label: "Modell" }, { label: "Wo" }, { label: "Umsetzungen", right: true }, { label: "Im ersten Anlauf", right: true }, { label: "Zurück", right: true }, { label: "An dich", right: true }, { label: "Gescheitert", right: true }, { label: "Offen", right: true }, { label: "Kosten je bestandener", right: true }, { label: "Dauer", right: true }]}>
                {quality.implementations.map((group) => (
                  <tr key={`${group.agentId}|${group.model}|${group.place}`}>
                    <td>{name(group.agentId)}</td>
                    <td className="font-mono text-xs">{group.model}</td>
                    <td>{group.place === "machine" ? "Rechner" : "Cloud"}</td>
                    <td className="text-right tabular-nums">{group.steps}</td>
                    <td className="text-right font-medium tabular-nums">{percent(group.firstPass)}</td>
                    <td className="text-right tabular-nums">{group.rework}</td>
                    <td className="text-right tabular-nums">{group.owner}</td>
                    <td className={cn("text-right tabular-nums", group.failed ? "text-destructive" : null)}>{group.failed}</td>
                    <td className="text-right tabular-nums text-muted-foreground">{group.open}</td>
                    <td className="text-right tabular-nums">{usd(group.costPerAccepted)}</td>
                    <td className="text-right tabular-nums">{group.meanMinutes === null ? "–" : `${group.meanMinutes.toLocaleString("de-DE")} min`}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Nothing>In den letzten {days} Tagen wurde kein Ticket umgesetzt.</Nothing>
            )}
          </Block>

          <Block title="Prüfungen der QA" hint="Wie die QA entschieden hat, je Modell. Eine QA, die fast alles durchlässt oder fast alles an dich gibt, prüft nicht.">
            {quality.reviews.length ? (
              <Table caption="Entscheidungen der QA je Modell" columns={[{ label: "Modell" }, { label: "Prüfungen", right: true }, { label: "Bestanden", right: true }, { label: "Nacharbeit", right: true }, { label: "An dich", right: true }, { label: "Ohne Ergebnis", right: true }]}>
                {quality.reviews.map((review) => (
                  <tr key={review.model}>
                    <td className="font-mono text-xs">{review.model}</td>
                    <td className="text-right tabular-nums">{review.steps}</td>
                    <td className="text-right tabular-nums">{review.pass}</td>
                    <td className="text-right tabular-nums">{review.changes}</td>
                    <td className="text-right tabular-nums">{review.human}</td>
                    <td className={cn("text-right tabular-nums", review.none ? "text-destructive" : null)}>{review.none}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Nothing>Noch keine Prüfung in diesem Zeitraum.</Nothing>
            )}
          </Block>

          {quality.rework ? <ReworkBlock rework={quality.rework} days={days} projects={projects} /> : null}

          <Block title="Regeln je Schritt" hint="Vier feste Prüfer bewerten jeden beendeten Schritt von 0 bis 1; hier der Mittelwert.">
            {quality.scores.length ? (
              <Table caption="Mittelwert der Prüfer je Mitarbeiter" columns={[{ label: "Wer" }, { label: "Regel" }, { label: "Mittel", right: true }, { label: "Schritte", right: true }]}>
                {quality.scores.map((score) => (
                  <tr key={`${score.agentId}|${score.scorer}`}>
                    <td>{name(score.agentId)}</td>
                    <td>{SCORER[score.scorer] ?? score.scorer}</td>
                    <td className="text-right tabular-nums">{percent(score.mean)}</td>
                    <td className="text-right tabular-nums">{score.steps}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Nothing>Noch kein bewerteter Schritt.</Nothing>
            )}
          </Block>

          <Block title={`Was nicht durchging (${quality.misses.length})`} hint="Die neuesten Umsetzungen, die die QA zurückgab, an dich übergab oder die scheiterten. Das ist das Material für eine Regressionssammlung: Aufgaben, an denen sich eine Änderung messen lässt.">
            {quality.misses.length ? (
              <ul className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60 bg-card/60">
                {quality.misses.map((miss) => (
                  <li key={miss.stepId} className="flex flex-col gap-1 p-3 text-sm">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <Link href={chatHref(miss.threadId, miss.projectId)} className={cn(textLink, "font-medium")}>
                        {miss.title ?? "Ohne Titel"}
                      </Link>
                      <span className={cn("text-xs", miss.outcome === "failed" ? "text-destructive" : "text-muted-foreground")}>{OUTCOME[miss.outcome]}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {[when(miss.at), miss.projectId ? (projects[miss.projectId] ?? miss.projectId) : null, name(miss.agentId), miss.model, `Durchgang ${miss.attempt}`].filter(Boolean).join(" · ")}
                    </span>
                    {miss.reason ? <span className="text-muted-foreground">{miss.reason}</span> : null}
                    {canManage && regression && miss.taskId ? (
                      adopted.has(miss.taskId) ? (
                        <span className="text-xs text-muted-foreground">In der Regressionssammlung.</span>
                      ) : (
                        <ActionForm action={adoptCase} values={{ taskId: miss.taskId, note: OUTCOME[miss.outcome] ?? "" }}>
                          <Submit variant="outline">Als Regressionsaufgabe übernehmen</Submit>
                        </ActionForm>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Nothing>Nichts zurückgegeben und nichts gescheitert.</Nothing>
            )}
          </Block>
          {regression ? <RegressionBlock regression={regression} projects={projects} canManage={canManage} /> : null}
          {retrieval ? <RetrievalBlock retrieval={retrieval} projects={projects} canManage={canManage} /> : null}
        </>
      ) : null}
    </Page>
  );
}
