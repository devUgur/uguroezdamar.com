import Link from "next/link";
import { withScope } from "@/src/lib/scope";
import { ActionForm, InstantSelect } from "@/src/ui/ActionForm";
import { Block, Dot, listBox, Nothing, selectField, textLink } from "@/src/ui/parts";
import { setFlowStart } from "../actions";
import type { FlowStart, FlowStartProject } from "../types";

interface FlowStartsBlockProps {
  /** Null when the agent API does not know self-starting flows yet. */
  projects: FlowStartProject[] | null;
  canManage: boolean;
}

const day = (at: number) => new Date(at * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
const byDefault = (flow: FlowStart) => (flow.default === "autopilot" ? "Wie Betriebsart" : "Voreinstellung: aus");

function when(flow: FlowStart): string {
  if (flow.event === "check_failed") return `Startet, wenn die CI des Zielbranches rot ist, höchstens ${flow.maxPerDay}-mal am Tag.`;
  return flow.everyDays === 7 ? "Startet einmal in der Woche." : `Startet alle ${flow.everyDays} Tage.`;
}

function Last({ projectId, last }: { projectId: string; last: NonNullable<FlowStart["last"]> }) {
  const href = last.taskId ? `${withScope("/?view=board", projectId)}&select=task:${last.taskId}` : null;
  const result = last.report === null ? (last.status === "backlog" ? "ohne Bericht beendet" : "Bericht steht aus") : last.tickets ? `${last.tickets} ${last.tickets === 1 ? "Ticket" : "Tickets"} angelegt` : "kein Ticket nötig";
  return (
    <div className="text-xs text-muted-foreground">
      <p>
        Zuletzt {day(last.at)}: {href ? <Link href={href} prefetch={false} className={textLink}>{last.title ?? "Ticket"}</Link> : (last.title ?? "wird gestartet")}, {result}.
      </p>
      {last.report ? (
        <details className="mt-1">
          <summary className="cursor-pointer">Bericht lesen</summary>
          <p className="mt-2 max-h-96 overflow-y-auto whitespace-pre-wrap break-words text-sm text-foreground">{last.report}</p>
        </details>
      ) : null}
    </div>
  );
}

/**
 * The flows the platform starts by itself (efficiency plan E18, ADR 0081): a red CI is looked into, a project is gone
 * through once a week. Each ends with a report and changes nothing; here the owner switches them and reads the last one.
 */
export function FlowStartsBlock({ projects, canManage }: FlowStartsBlockProps) {
  return (
    <Block
      title="Abläufe, die von selbst starten"
      hint="DevOps liest, schreibt einen Bericht und ändert nichts. Was zu tun ist, legt die Plattform als Ticket an: bei roter CI bereit zur Umsetzung, aus der Pflege im Backlog. Jeder Lauf verbraucht Modellaufrufe im Rahmen deiner Grenzen."
    >
      {projects?.length ? (
        <ul className={listBox}>
          {projects.map((project) => (
            <li key={project.projectId} className="space-y-3 p-4">
              <p className="truncate text-sm font-medium">{project.name}</p>
              {project.flows.map((flow) => (
                <div key={flow.flow} className="grid items-start gap-x-4 gap-y-2 @2xl:grid-cols-[1fr_12rem]">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm">
                      <Dot tone={flow.enabled ? "good" : "quiet"} />
                      {flow.label} <span className="text-xs text-muted-foreground">{flow.enabled ? "an" : "aus"}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">{when(flow)}</p>
                    {flow.last ? <Last projectId={project.projectId} last={flow.last} /> : null}
                  </div>
                  <ActionForm action={setFlowStart} values={{ projectId: project.projectId, flow: flow.flow }}>
                    <InstantSelect key={String(flow.choice)} name="choice" defaultValue={flow.choice === null ? "default" : flow.choice ? "on" : "off"} disabled={!canManage} aria-label={`${flow.label} in ${project.name}`} className={selectField}>
                      <option value="default">{byDefault(flow)}</option>
                      <option value="on">An</option>
                      <option value="off">Aus</option>
                    </InstantSelect>
                  </ActionForm>
                </div>
              ))}
            </li>
          ))}
        </ul>
      ) : (
        <Nothing>{projects ? "Noch kein Projekt." : "Diese Agenten-API kennt solche Abläufe noch nicht."}</Nothing>
      )}
    </Block>
  );
}
