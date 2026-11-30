"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { CloudIcon, ExternalLinkIcon, MessageSquareIcon, MonitorIcon } from "lucide-react";
import { Badge, Button, Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@ugur/ui";
import type { AgentSummary, OfficeDelivery, Seat, SeatRun } from "../../types";
import { runningStep } from "../board/progress";
import { StepProgress } from "../board/StepProgress";
import { AgentAvatar } from "../hud/AgentAvatar";
import { Facts } from "../office/ConfigParts";
import { doingAt } from "../office/seats";
import { usePortalUrl } from "../portal";
import { groupTitle, Panel, rowButton, rowList } from "./frame";
import type { AgentTab, Selection } from "./selection";

interface SeatViewProps {
  seat: Seat;
  /** The developer who sits here. */
  person: AgentSummary | null;
  deliveries: OfficeDelivery[];
  projectName: (id: string | null) => string;
  onSelect: (selection: Selection, tab?: AgentTab) => void;
  onBack: () => void;
}

const PLATFORM: Record<string, string> = { win32: "Windows", darwin: "macOS", linux: "Linux" };
const RUN_STATUS: Record<string, string> = { done: "fertig", failed: "fehlgeschlagen", stopped: "gestoppt", step_limit: "Schrittgrenze erreicht" };

const time = (ms: number) => new Date(ms).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });

function deviceRows({ device, capabilities, projectId, lastSeenAt, status }: Seat, projectName: SeatViewProps["projectName"]): [string, ReactNode][] {
  const rows: [string, ReactNode][] = [];
  if (device?.platform) rows.push(["System", PLATFORM[device.platform] ?? device.platform]);
  if (device?.logicalCpus) rows.push(["Prozessor", `${device.logicalCpus} Kerne`]);
  if (device?.memoryBytes) rows.push(["Speicher", `${Math.round(device.memoryBytes / 1024 ** 3)} GB`]);
  if (capabilities) {
    rows.push(["Programmiert mit", capabilities.coders.join(", ") || "kein CLI gefunden"]);
    rows.push(["Container", capabilities.containers ? "bereit" : "nicht bereit"]);
  }
  rows.push(["Arbeitet für", projectId ? projectName(projectId) : "alle Projekte"]);
  if (status === "offline" && lastSeenAt) rows.push(["Zuletzt da", time(lastSeenAt * 1000)]);
  return rows;
}

function Run({ run, onSelect }: { run: SeatRun; onSelect: SeatViewProps["onSelect"] }) {
  const { taskId } = run;
  const text = (
    <>
      <span className="line-clamp-2 text-sm">{run.title ?? "Ohne Ticket"}</span>
      <span className="text-xs text-muted-foreground">
        {RUN_STATUS[run.status] ?? run.status} · {time(run.startedAt)}
        {run.endedAt ? ` · ${Math.max(1, Math.round((run.endedAt - run.startedAt) / 60_000))} Min.` : ""}
      </span>
    </>
  );
  if (!taskId) return <div className="flex flex-col gap-0.5 px-3 py-2.5">{text}</div>;
  return (
    <button type="button" onClick={() => onSelect({ kind: "task", id: taskId })} className={rowButton}>
      {text}
    </button>
  );
}

/** A workplace: the machine or the cloud, what runs there now and what ran last. */
export function SeatView({ seat, person, deliveries, projectName, onSelect, onBack }: SeatViewProps) {
  const portalUrl = usePortalUrl();
  const online = seat.status === "online";
  const doing = doingAt(seat);
  return (
    <Panel
      title={seat.name}
      kicker={seat.kind === "cloud" ? "Arbeitsplatz in der Cloud" : "Rechner"}
      media={person ? <AgentAvatar agent={person} activity={doing ? "working" : "idle"} size="lg" /> : undefined}
      onBack={onBack}
      header={
        <div className="flex flex-wrap items-center gap-2 px-1">
          <Badge variant={online ? "default" : "outline"}>
            {seat.kind === "cloud" ? <CloudIcon /> : <MonitorIcon />}
            {online ? "online" : "offline"}
          </Badge>
          <span className="text-xs text-muted-foreground">{doing ?? (online ? "frei für den nächsten Auftrag" : "leerer Platz")}</span>
        </div>
      }
    >
      {seat.jobs.map((job) => {
        const step = runningStep(deliveries.find((delivery) => delivery.taskId === job.taskId));
        return (
          <section key={job.threadId} aria-label="Laufender Auftrag" className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
            <button type="button" onClick={() => onSelect({ kind: "task", id: job.taskId })} className="flex flex-col gap-0.5 rounded-sm text-left hover:underline hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="text-xs text-muted-foreground">Läuft gerade · {projectName(job.projectId)}</span>
              <span className="text-sm">{job.title}</span>
            </button>
            {step ? <StepProgress step={step} /> : null}
            {/* The run step by step, as it happens on this machine or in the cloud (ADR 0049). */}
            <Button asChild variant="outline" size="sm" className="self-start">
              <Link href={`/chat/${job.threadId}`}>
                <MessageSquareIcon data-icon="inline-start" />
                Live-Protokoll
              </Link>
            </Button>
          </section>
        );
      })}

      <section className="flex flex-col gap-2">
        <h3 className={groupTitle}>{seat.kind === "cloud" ? "Umgebung" : "Gerät"}</h3>
        <Facts rows={deviceRows(seat, projectName)} />
      </section>

      <section className="flex flex-col gap-2">
        <h3 className={groupTitle}>Letzte Läufe</h3>
        {seat.recent.length ? (
          <ul className={rowList}>
            {seat.recent.map((run) => (
              <li key={run.runId}>
                <Run run={run} onSelect={onSelect} />
              </li>
            ))}
          </ul>
        ) : (
          <Empty className="border p-4">
            <EmptyHeader>
              <EmptyTitle className="text-sm">Noch nichts gelaufen</EmptyTitle>
              <EmptyDescription className="text-xs">Aufträge dieses Platzes erscheinen hier.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </section>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => onSelect({ kind: "agent", id: "developer" })}>
          <MessageSquareIcon data-icon="inline-start" />
          Entwickler öffnen
        </Button>
        <Button asChild variant="ghost" size="sm">
          <a href={`${portalUrl}/settings/machines`}>
            <ExternalLinkIcon data-icon="inline-start" />
            Rechner verwalten
          </a>
        </Button>
      </div>
    </Panel>
  );
}
