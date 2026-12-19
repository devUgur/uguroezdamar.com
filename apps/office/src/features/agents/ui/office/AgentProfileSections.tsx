import Link from "next/link";
import { cn } from "@ugur/core";
import type { AgentProfile } from "../../types";
import { mono, Section, usd } from "./ConfigParts";
import { MemoryEditor } from "./MemoryEditor";
import { roleName } from "@/src/lib/words";

const FLOW: Record<string, string> = { planning: "Planung", onboarding: "Ziel", delivery: "Lieferung", "ci-failure": "CI rot", upkeep: "Pflege" };
const KIND: Record<string, string> = { chat: "Gespräch", task: "Ticket", review: "Prüfung" };
const STATUS: Record<string, string> = { done: "fertig", failed: "fehlgeschlagen", stopped: "gestoppt", running: "läuft", step_limit: "Schrittgrenze" };

const when = (ms: number) => new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });

/**
 * What an employee can do and has done (GET /api/agents/:id/config, `profile`): skills, the workflows it takes a step
 * in, what it remembers per project and its latest runs. Each part says so plainly when there is nothing.
 */
export function AgentProfileSections({ agentId, profile }: { agentId: string; profile: AgentProfile }) {
  const { skills, workflows, memory, runs } = profile;
  return (
    <>
      <Section title={`Workflows (${workflows.length})`}>
        {workflows.length ? (
          <ul className="flex flex-col gap-3">
            {workflows.map((flow) => (
              <li key={flow.kind} className="flex flex-col gap-1.5">
                <span className="text-muted-foreground">{FLOW[flow.kind] ?? flow.kind}</span>
                <ol className="flex flex-wrap items-center gap-1.5" aria-label={`Schritte: ${FLOW[flow.kind] ?? flow.kind}`}>
                  {flow.steps.map((step, index) => (
                    <li key={step.id} className="flex items-center gap-1.5">
                      {index ? <span aria-hidden className="text-muted-foreground">→</span> : null}
                      <span className={cn("rounded-md border px-2 py-0.5 text-xs", step.mine ? "border-primary bg-primary/15 font-medium" : "border-border text-muted-foreground")} title={step.mine ? "Dieser Schritt gehört diesem Mitarbeiter" : `Schritt von ${roleName(step.agentId)}`}>
                        {step.label}
                      </span>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">In keinem Workflow hat diese Rolle einen eigenen Schritt. Sie arbeitet im Gespräch oder wird von anderen gefragt.</p>
        )}
      </Section>

      <Section title={`Skills (${skills.length})`}>
        {skills.length ? (
          <ul className="flex flex-col gap-3">
            {skills.map((skill) => (
              <li key={skill.id} className="flex flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  {mono(skill.id)}
                  <span className="text-xs text-muted-foreground">
                    {[skill.steps.length ? `Schritt ${skill.steps.join(", ")}` : "jeder Schritt", skill.profiles.length ? `Profil ${skill.profiles.join(", ")}` : null].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="text-muted-foreground">{skill.description}</span>
                <details>
                  <summary className="cursor-pointer text-xs text-muted-foreground underline-offset-4 hover:underline">{skill.rules.length} Regeln</summary>
                  <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-xs">
                    {skill.rules.map((rule) => (
                      <li key={rule}>{rule}</li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">Für diese Rolle ist kein Skill hinterlegt. Die Plattform gibt Skills in Workflow-Schritten mit, nicht im freien Gespräch.</p>
        )}
      </Section>

      <Section title="Gedächtnis">
        <p className="text-xs text-muted-foreground">Was dieser Mitarbeiter über Gespräche hinweg behält: eigene Notizen je Projekt. Sie gehen in jeden seiner Läufe im Projekt ein. Innerhalb eines Gesprächs kommt eine Zusammenfassung dazu.</p>
        {memory.working.length ? (
          <ul className="flex flex-col gap-3">
            {memory.working.map((entry) => (
              <li key={entry.projectId} className="flex flex-col gap-1">
                <span className="flex flex-wrap items-baseline gap-2">
                  <span className="font-medium">{entry.project}</span>
                  <span className="text-xs text-muted-foreground">
                    Fassung {entry.version} · {when(entry.updatedAt * 1000)}
                  </span>
                  <Link href={`/settings/projects/${encodeURIComponent(entry.projectId)}/graph`} className="text-xs underline underline-offset-4">
                    Wissensgraph
                  </Link>
                </span>
                <MemoryEditor agentId={agentId} projectId={entry.projectId} content={entry.content} version={entry.version} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">Noch keine eigenen Notizen. Sie entstehen, wenn der Mitarbeiter in einem Projekt etwas festhält.</p>
        )}
        {memory.shared.length ? (
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {memory.shared.map((entry) => (
              <li key={entry.projectId}>
                {entry.project}: {entry.notes} Projekt-Notizen, die jeder Mitarbeiter dort liest ·{" "}
                <Link href={`/settings/projects/${encodeURIComponent(entry.projectId)}/graph`} className="underline underline-offset-4">
                  Wissensgraph
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </Section>

      <Section title={`Läufe (${runs.total})`}>
        {runs.total ? (
          <>
            <p className="text-xs text-muted-foreground">
              {runs.done} fertig, {runs.failed} fehlgeschlagen ·{" "}
              <Link href={`/settings/usage/runs?agent=${encodeURIComponent(agentId)}`} className="underline underline-offset-4">
                alle Läufe
              </Link>
            </p>
            <ul className="flex flex-col gap-2">
              {runs.latest.map((run) => (
                <li key={run.id} className="flex flex-col">
                  <Link href={`/settings/usage/runs/${encodeURIComponent(run.id)}`} className="truncate underline-offset-4 hover:underline">
                    {run.title ?? KIND[run.kind] ?? run.kind}
                  </Link>
                  <span className={cn("text-xs", run.status === "failed" ? "text-destructive" : "text-muted-foreground")}>
                    {[when(run.startedAt), STATUS[run.status] ?? run.status, run.seatId && run.seatId !== "cloud" ? "auf einem Rechner" : "Cloud", `${run.modelCalls} Modell, ${run.toolCalls} Werkzeug`, usd(run.costUsd)].join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-muted-foreground">Noch kein Lauf.</p>
        )}
      </Section>
    </>
  );
}
