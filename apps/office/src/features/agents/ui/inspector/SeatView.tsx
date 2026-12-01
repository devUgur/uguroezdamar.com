"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@ugur/core";
import { CloudIcon, MessageSquareIcon, MonitorIcon, SlidersHorizontalIcon, UserRoundIcon } from "lucide-react";
import { Badge, Button, Empty, EmptyDescription, EmptyHeader, EmptyTitle, Tabs, TabsContent, TabsList, TabsTrigger } from "@ugur/ui";
import { ThreadLink } from "../chat/ThreadLink";
import type { AgentSummary, OfficeDelivery, OfficeScope, OfficeTask, Seat, SeatRun } from "../../types";
import { runningStep } from "../board/progress";
import { StepProgress } from "../board/StepProgress";
import { AgentAvatar } from "../hud/AgentAvatar";
import { Facts } from "../office/ConfigParts";
import { doingAt, isWaiting } from "../office/seats";
import type { AgentLiveState } from "../office/agentState";
import { ActivityStream } from "../stream/ActivityStream";
import { AgentChat } from "./AgentChat";
import { groupTitle, Panel, rowButton, rowList } from "./frame";
import type { AgentTab, Selection } from "./selection";

interface SeatViewProps {
  seat: Seat;
  /** The developer who sits here. */
  person: AgentSummary | null;
  /** The agent behind every developer. */
  developer: AgentSummary | null;
  state: AgentLiveState | undefined;
  scope: OfficeScope;
  scopeName: string | null;
  tasks: OfficeTask[];
  tab: AgentTab;
  onTab: (tab: AgentTab) => void;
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

const TABS = [
  { value: "chat", label: "Gespräch" },
  { value: "log", label: "Verlauf" },
  { value: "work", label: "Arbeitsplatz" },
] as const;

/** A workplace: the developer who sits there, what he did, and the machine or the cloud with what runs there. */
export function SeatView({ seat, person, developer, state, scope, scopeName, tasks, tab, onTab, deliveries, projectName, onSelect, onBack }: SeatViewProps) {
  const online = seat.status === "online";
  const doing = doingAt(seat);
  const shown = TABS.find((entry) => entry.value === tab)?.value ?? "work";
  const agent = developer && person ? { ...developer, name: person.name } : developer;
  return (
    <Tabs value={shown} onValueChange={(next) => onTab(TABS.find((entry) => entry.value === next)?.value ?? "chat")} className="h-full gap-0">
    <Panel
      title={person?.name ?? seat.name}
      kicker={seat.kind === "cloud" ? "Arbeitsplatz in der Cloud" : "Rechner"}
      media={person ? <AgentAvatar agent={person} activity={state?.activity ?? "idle"} size="lg" /> : undefined}
      onBack={onBack}
      header={
        <div className="flex flex-wrap items-center gap-2 px-1">
          <Badge variant={online ? "default" : "outline"}>
            {seat.kind === "cloud" ? <CloudIcon /> : <MonitorIcon />}
            {online ? "online" : "offline"}
          </Badge>
          <span className={cn("text-xs text-muted-foreground", seat.jobs.some(isWaiting) && "text-destructive")}>{doing ?? (online ? "frei für den nächsten Auftrag" : "leerer Platz")}</span>
        </div>
      }
      tabs={
        <TabsList variant="line" className="h-8 w-full justify-start gap-1 overflow-x-auto p-0">
          {TABS.map((entry) => (
            <TabsTrigger key={entry.value} value={entry.value} className="flex-none px-2 text-xs group-data-[orientation=horizontal]/tabs:after:bottom-0">
              {entry.label}
            </TabsTrigger>
          ))}
        </TabsList>
      }
      flush
    >
      <TabsContent value="chat" className="h-full min-h-0">
        {agent ? <AgentChat key={`${seat.id}:${scope ?? ""}`} agent={agent} projectId={scope} scopeName={scopeName} seatId={seat.kind === "cloud" ? null : seat.id} /> : null}
      </TabsContent>
      <TabsContent value="log" className="h-full min-h-0">
        <ActivityStream key={seat.id} seatId={seat.id} personId={seat.occupant.id} tasks={tasks} people={person ? [person] : []} />
      </TabsContent>
      <TabsContent value="work" className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4">
      {seat.jobs.map((job) => {
        const step = runningStep(deliveries.find((delivery) => delivery.taskId === job.taskId));
        return (
          <section key={job.threadId} aria-label="Laufender Auftrag" className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
            <button type="button" onClick={() => onSelect({ kind: "task", id: job.taskId })} className="flex flex-col gap-0.5 rounded-sm text-left hover:underline hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="text-xs text-muted-foreground">{isWaiting(job) ? "Wartet auf deine Freigabe" : "Läuft gerade"} · {projectName(job.projectId)}</span>
              <span className="text-sm">{job.title}</span>
            </button>
            {step ? <StepProgress step={step} /> : null}
            {/* The run step by step, as it happens on this machine or in the cloud (ADR 0049). */}
            <div className="flex flex-wrap gap-2">
              {isWaiting(job) ? (
                <Button type="button" size="sm" onClick={() => onSelect({ kind: "approvals" })}>
                  Freigabe ansehen
                </Button>
              ) : null}
              <Button asChild variant="outline" size="sm">
                <ThreadLink threadId={job.threadId}>
                  <MessageSquareIcon data-icon="inline-start" />
                  Live-Protokoll
                </ThreadLink>
              </Button>
            </div>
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
        <Button type="button" variant="outline" size="sm" onClick={() => onSelect({ kind: "agent", id: "developer" }, "settings")}>
          <UserRoundIcon data-icon="inline-start" />
          Rolle einstellen
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link href="/settings/machines">
            <SlidersHorizontalIcon data-icon="inline-start" />
            Rechner verwalten
          </Link>
        </Button>
      </div>
      </TabsContent>
    </Panel>
    </Tabs>
  );
}
