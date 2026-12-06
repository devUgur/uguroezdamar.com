"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@ugur/core";
import {
  ActivityIcon,
  BookOpenCheckIcon,
  CloudIcon,
  MessageSquareIcon,
  MonitorIcon,
  Settings2Icon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  UserRoundIcon,
} from "lucide-react";
import {
  Badge,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Tabs,
  TabsContent,
} from "@ugur/ui";
import { useAgentPanels } from "@/src/ui/agentPanels";
import {
  BLOCKER,
  codersText,
  memoryText,
  platformText,
  READY_LABEL,
  readinessOf,
  seenText,
  twinText,
} from "@/src/lib/seat";
import { ThreadLink } from "../chat/ThreadLink";
import type {
  AgentSummary,
  OfficeDelivery,
  OfficeScope,
  OfficeTask,
  PolicyCatalog,
  Seat,
  SeatRun,
  ThreadProject,
} from "../../types";
import { runningStep } from "../board/progress";
import { StepProgress } from "../board/StepProgress";
import { AgentAvatar } from "../hud/AgentAvatar";
import { AgentSettingsPanel } from "../office/AgentSettingsPanel";
import { Facts } from "../office/ConfigParts";
import { PermissionsPanel } from "../office/PermissionsPanel";
import { doingAt, isWaiting } from "../office/seats";
import type { AgentLiveState } from "../office/agentState";
import { ActivityStream } from "../stream/ActivityStream";
import { AgentChat } from "./AgentChat";
import { AgentFacts } from "./AgentFacts";
import { groupTitle, Panel, rowButton, rowList } from "./frame";
import { InspectorTabs, type InspectorTab } from "./InspectorTabs";
import { DEFAULT_AGENT_TAB, type AgentTab, type Selection } from "./selection";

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
  projects: ThreadProject[];
  policies: PolicyCatalog | null;
  canManage: boolean;
  onChanged: () => void;
  projectName: (id: string | null) => string;
  onSelect: (selection: Selection, tab?: AgentTab) => void;
  onBack: () => void;
}

const RUN_STATUS: Record<string, string> = {
  done: "fertig",
  failed: "fehlgeschlagen",
  stopped: "gestoppt",
  step_limit: "Schrittgrenze erreicht",
};

const time = (ms: number) =>
  new Date(ms).toLocaleString("de-DE", {
    dateStyle: "short",
    timeStyle: "short",
  });

/** What the machine itself reported with its last sign of life; nothing here is typed in by hand. */
function deviceRows(
  { kind, device, capabilities, projectId, lastSeenAt, status }: Seat,
  projectName: SeatViewProps["projectName"],
): [string, ReactNode][] {
  const rows: [string, ReactNode][] = [];
  if (device?.hostname) rows.push(["Computer", device.hostname]);
  if (device?.platform)
    rows.push([
      "System",
      [platformText(device.platform), device.architecture]
        .filter(Boolean)
        .join(" · "),
    ]);
  if (device?.logicalCpus)
    rows.push(["Prozessor", `${device.logicalCpus} Kerne`]);
  if (device?.memoryBytes)
    rows.push(["Speicher", memoryText(device.memoryBytes)]);
  if (capabilities) {
    rows.push([
      "Programmiert mit",
      codersText(capabilities) ?? "kein Abo angemeldet",
    ]);
    rows.push(["Docker", capabilities.containers ? "läuft" : "läuft nicht"]);
  }
  rows.push([
    "Arbeitet für",
    projectId ? projectName(projectId) : "alle Projekte",
  ]);
  if (kind === "node" && lastSeenAt)
    rows.push([
      status === "offline" ? "Zuletzt da" : "Lebenszeichen",
      status === "offline"
        ? time(lastSeenAt * 1000)
        : seenText(lastSeenAt, Date.now()),
    ]);
  return rows;
}

function Run({
  run,
  onSelect,
}: {
  run: SeatRun;
  onSelect: SeatViewProps["onSelect"];
}) {
  const { taskId } = run;
  const text = (
    <>
      <span className="line-clamp-2 text-sm">{run.title ?? "Ohne Ticket"}</span>
      <span className="text-xs text-muted-foreground">
        {RUN_STATUS[run.status] ?? run.status} · {time(run.startedAt)}
        {run.endedAt
          ? ` · ${Math.max(1, Math.round((run.endedAt - run.startedAt) / 60_000))} Min.`
          : ""}
      </span>
    </>
  );
  if (!taskId)
    return <div className="flex flex-col gap-0.5 px-3 py-2.5">{text}</div>;
  return (
    <button
      type="button"
      onClick={() => onSelect({ kind: "task", id: taskId })}
      className={rowButton}
    >
      {text}
    </button>
  );
}

const TABS = [
  { value: "profile", label: "Profil", icon: UserRoundIcon },
  { value: "chat", label: "Gespräche", icon: MessageSquareIcon },
  { value: "log", label: "Verlauf", icon: ActivityIcon },
  { value: "work", label: "Arbeitsplatz", icon: MonitorIcon },
  { value: "permissions", label: "Berechtigungen", icon: ShieldCheckIcon },
  { value: "skills", label: "Skills", icon: BookOpenCheckIcon },
  { value: "settings", label: "Einstellungen", icon: Settings2Icon },
] as const satisfies readonly InspectorTab<AgentTab>[];

/** Model, limits and permissions belong to the role: one setting for the developer at every seat. */
const SHARED = "Das gilt für alle Entwickler, an jedem Arbeitsplatz.";

/** A workplace: the developer who sits there, what he did, and the machine or the cloud with what runs there. */
export function SeatView({
  seat,
  person,
  developer,
  state,
  scope,
  scopeName,
  tasks,
  tab,
  onTab,
  deliveries,
  projects,
  policies,
  canManage,
  onChanged,
  projectName,
  onSelect,
  onBack,
}: SeatViewProps) {
  const online = seat.status === "online";
  const { state: ready, blockers } = readinessOf(seat);
  const doing = doingAt(seat);
  const { skills: Skills } = useAgentPanels();
  const tabs = Skills ? TABS : TABS.filter((entry) => entry.value !== "skills");
  const shown =
    tabs.find((entry) => entry.value === tab)?.value ?? DEFAULT_AGENT_TAB;
  const agent =
    developer && person ? { ...developer, name: person.name } : developer;
  return (
    <Tabs
      value={shown}
      onValueChange={(next) =>
        onTab(
          tabs.find((entry) => entry.value === next)?.value ??
            DEFAULT_AGENT_TAB,
        )
      }
      orientation="vertical"
      className="h-full flex-col gap-0"
    >
      <Panel
        title={person?.name ?? seat.name}
        kicker={seat.kind === "cloud" ? "Arbeitsplatz in der Cloud" : "Rechner"}
        media={
          person ? (
            <AgentAvatar
              agent={person}
              activity={state?.activity ?? "idle"}
              size="lg"
            />
          ) : undefined
        }
        onBack={onBack}
        header={
          <div className="flex flex-wrap items-center gap-2 px-1">
            <Badge
              variant={
                ready === "ready" || ready === "working"
                  ? "default"
                  : ready === "offline"
                    ? "outline"
                    : "destructive"
              }
            >
              {seat.kind === "cloud" ? <CloudIcon /> : <MonitorIcon />}
              {READY_LABEL[ready]}
            </Badge>
            <span
              className={cn(
                "text-xs text-muted-foreground",
                seat.jobs.some(isWaiting) && "text-destructive",
              )}
            >
              {doing ??
                (ready === "ready"
                  ? "nimmt den nächsten Auftrag"
                  : ready === "blocked"
                    ? blockers
                        .map((blocker) => BLOCKER[blocker].label)
                        .join(", ")
                    : online
                      ? "verbunden"
                      : "leerer Platz")}
            </span>
          </div>
        }
        nav={
          <InspectorTabs
            tabs={tabs}
            label={`Bereiche von ${person?.name ?? seat.name}`}
          />
        }
        flush
      >
        {shown === "profile" ? (
          <TabsContent
            value="profile"
            className="flex h-full min-h-0 flex-col gap-5 overflow-y-auto p-4"
          >
            <div className="flex flex-col gap-1 text-sm">
              {developer?.summary ? <p>{developer.summary}</p> : null}
              <p className="text-muted-foreground">
                {person ? `${person.name} sitzt an diesem Arbeitsplatz. ` : ""}
                {SHARED}
              </p>
            </div>
            <AgentFacts agentId="developer" tab="profile" />
          </TabsContent>
        ) : null}
        <TabsContent value="chat" className="h-full min-h-0">
          {agent ? (
            <AgentChat
              key={`${seat.id}:${scope ?? ""}`}
              agent={agent}
              projectId={scope}
              scopeName={scopeName}
              seatId={seat.kind === "cloud" ? null : seat.id}
              pulse={`${state?.activity ?? "idle"}:${state?.since ?? 0}`}
            />
          ) : null}
        </TabsContent>
        <TabsContent value="log" className="h-full min-h-0">
          <ActivityStream
            key={seat.id}
            seatId={seat.id}
            personId={seat.occupant.id}
            projectId={scope}
            scopeName={scopeName}
            tasks={tasks}
            people={person ? [person] : []}
          />
        </TabsContent>
        <TabsContent
          value="work"
          className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4"
        >
          {seat.jobs.map((job) => {
            const step = runningStep(
              deliveries.find((delivery) => delivery.taskId === job.taskId),
            );
            return (
              <section
                key={job.threadId}
                aria-label="Laufender Auftrag"
                className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3"
              >
                <button
                  type="button"
                  onClick={() => onSelect({ kind: "task", id: job.taskId })}
                  className="flex flex-col gap-0.5 rounded-sm text-left hover:underline hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="text-xs text-muted-foreground">
                    {isWaiting(job)
                      ? "Wartet auf deine Freigabe"
                      : "Läuft gerade"}{" "}
                    · {projectName(job.projectId)}
                  </span>
                  <span className="text-sm">{job.title}</span>
                </button>
                {step ? <StepProgress step={step} /> : null}
                {/* The run step by step, as it happens on this machine or in the cloud (ADR 0049). */}
                <div className="flex flex-wrap gap-2">
                  {isWaiting(job) ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => onSelect({ kind: "approvals" })}
                    >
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

          {seat.sameMachineAs || (ready !== "offline" && blockers.length) ? (
            <section
              aria-label="Was diesem Platz fehlt"
              className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"
            >
              {seat.sameMachineAs ? (
                <p>{twinText(seat.sameMachineAs)}</p>
              ) : null}
              {ready === "offline"
                ? null
                : blockers.map((blocker) => (
                    <p key={blocker}>
                      <span className="font-medium">
                        {BLOCKER[blocker].label}.
                      </span>{" "}
                      {BLOCKER[blocker].hint}
                    </p>
                  ))}
              {ready !== "offline" && blockers.length ? (
                <Link
                  href="/settings/machines"
                  className="self-start underline underline-offset-4"
                >
                  Befehle unter Einstellungen → Rechner
                </Link>
              ) : null}
            </section>
          ) : null}

          <section className="flex flex-col gap-2">
            <h3 className={groupTitle}>
              {seat.kind === "cloud" ? "Umgebung" : "Gerät"}
            </h3>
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
                  <EmptyTitle className="text-sm">
                    Noch nichts gelaufen
                  </EmptyTitle>
                  <EmptyDescription className="text-xs">
                    Aufträge dieses Platzes erscheinen hier.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </section>

          <div className="flex flex-wrap gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/settings/machines">
                <SlidersHorizontalIcon data-icon="inline-start" />
                Rechner verwalten
              </Link>
            </Button>
          </div>
        </TabsContent>
        {shown === "skills" && Skills ? (
          <TabsContent
            value="skills"
            className="flex h-full min-h-0 flex-col gap-5 overflow-y-auto p-4"
          >
            <p className="text-sm text-muted-foreground">{SHARED}</p>
            <Skills
              agentId="developer"
              agentName={person?.name ?? "Developer"}
              projectId={scope}
              canManage={canManage}
            />
          </TabsContent>
        ) : null}
        {shown === "permissions" || shown === "settings" ? (
          <TabsContent
            value={shown}
            className="flex h-full min-h-0 flex-col gap-5 overflow-y-auto p-4"
          >
            {shown === "permissions" ? (
              <PermissionsPanel
                agentId="developer"
                name={person?.name ?? "Developer"}
                shared={SHARED}
                scope={scope}
                projects={projects}
                policies={policies}
                canManage={canManage}
                onChanged={onChanged}
              />
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  {SHARED} Auf einem Rechner arbeitet das dort angemeldete
                  Coding-CLI; das Modell hier gilt für Gespräche und für die
                  Umsetzung in der Cloud.
                </p>
                <AgentSettingsPanel agentId="developer" onSaved={onChanged} />
              </>
            )}
          </TabsContent>
        ) : null}
      </Panel>
    </Tabs>
  );
}
