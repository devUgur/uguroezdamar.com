"use client";

import { cn } from "@ugur/core";
import {
  ActivityIcon,
  BookOpenCheckIcon,
  CloudIcon,
  MessageSquareIcon,
  MonitorIcon,
  Settings2Icon,
  ShieldCheckIcon,
  UserRoundIcon,
} from "lucide-react";
import {
  Badge,
  Tabs,
  TabsContent,
} from "@ugur/ui";
import { useAgentPanels } from "@/src/ui/agentPanels";
import {
  BLOCKER,
  READY_LABEL,
  readinessOf,
} from "@/src/lib/seat";
import type {
  AgentSummary,
  OfficeDelivery,
  OfficeScope,
  OfficeTask,
  PolicyCatalog,
  Seat,
  ThreadProject,
} from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import { AgentSettingsPanel } from "../office/AgentSettingsPanel";
import { PermissionsPanel } from "../office/PermissionsPanel";
import { doingAt, isWaiting } from "../office/seats";
import type { AgentLiveState } from "../office/agentState";
import { ActivityStream } from "../stream/ActivityStream";
import { AgentChat } from "./AgentChat";
import { AgentFacts } from "./AgentFacts";
import { Panel } from "./frame";
import { InspectorTabs, type InspectorTab } from "./InspectorTabs";
import { SeatWork } from "./SeatWork";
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
          <SeatWork seat={seat} deliveries={deliveries} projectName={projectName} onSelect={onSelect} />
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
