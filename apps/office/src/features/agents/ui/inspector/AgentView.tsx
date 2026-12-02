"use client";

import { useEffect, useState } from "react";
import { cn } from "@ugur/core";
import { ActivityIcon, BriefcaseIcon, EllipsisIcon, MessageSquareIcon, Settings2Icon, ShieldCheckIcon, UserRoundIcon } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, Skeleton, Tabs, TabsContent } from "@ugur/ui";
import { loadAgentConfig } from "../../actions";
import type { AgentConfig, AgentSummary, OfficeDelivery, OfficeScope, OfficeTask, PolicyCatalog, ThreadProject } from "../../types";
import { STATUS_LABEL } from "../board/board";
import { progressLine, runningStep } from "../board/progress";
import { StepBar, StepProgress } from "../board/StepProgress";
import { useNow } from "../board/useNow";
import { AgentActions, type AgentAction, type PersonFacts } from "../hud/AgentActions";
import { AgentAvatar } from "../hud/AgentAvatar";
import { AgentConfigView } from "../office/AgentConfigView";
import { AgentSettingsPanel } from "../office/AgentSettingsPanel";
import { PermissionsPanel } from "../office/PermissionsPanel";
import { WorkSection } from "../office/AgentWorkSections";
import { ACTIVITY_LABEL, type AgentLiveState } from "../office/agentState";
import { ActivityStream } from "../stream/ActivityStream";
import { AgentChat } from "./AgentChat";
import { Panel } from "./frame";
import { InspectorTabs, type InspectorTab } from "./InspectorTabs";
import { AGENT_TABS, type AgentTab, type Selection } from "./selection";

interface AgentViewProps {
  agent: AgentSummary;
  state: AgentLiveState | undefined;
  /** For the menu; null when nobody stands for this agent in the world. */
  facts: PersonFacts | null;
  scope: OfficeScope;
  scopeName: string | null;
  tasks: OfficeTask[];
  deliveries: OfficeDelivery[];
  projects: ThreadProject[];
  policies: PolicyCatalog | null;
  canManage: boolean;
  onChanged: () => void;
  tab: AgentTab;
  onTab: (tab: AgentTab) => void;
  onSelect: (selection: Selection) => void;
  onAction: (personId: string, action: AgentAction) => void;
  onBack: () => void;
}

/** The menu, in its order: who the agent is comes first. */
const MENU = [
  { value: "profile", label: "Profil", icon: UserRoundIcon },
  { value: "chat", label: "Gespräch", icon: MessageSquareIcon },
  { value: "log", label: "Verlauf", icon: ActivityIcon },
  { value: "work", label: "Arbeit", icon: BriefcaseIcon },
  { value: "permissions", label: "Berechtigungen", icon: ShieldCheckIcon },
  { value: "settings", label: "Einstellungen", icon: Settings2Icon },
] as const satisfies readonly InspectorTab<AgentTab>[];
const ACTIVE = new Set(["in_progress", "review", "qa"]);

/** One agent. The header is two lines, so that the conversation has the room; everything else has a tab. */
export function AgentView({ agent, state, facts, scope, scopeName, tasks, deliveries, projects, policies, canManage, onChanged, tab, onTab, onSelect, onAction, onBack }: AgentViewProps) {
  const activity = state?.activity ?? "idle";
  // What the agent works on right now comes first; otherwise the open ticket that is assigned to it.
  const work = deliveries.map((delivery) => ({ delivery, step: runningStep(delivery) })).find(({ step }) => step?.agentId === agent.id);
  const current = (work && tasks.find((task) => task.id === work.delivery.taskId)) ?? tasks.find((task) => task.agent?.id === agent.id && ACTIVE.has(task.status)) ?? null;
  const step = work?.step ?? null;
  const now = useNow(step !== null);

  return (
    <Tabs value={tab} onValueChange={(next) => onTab(AGENT_TABS.find((entry) => entry === next) ?? "chat")} orientation="vertical" className="h-full flex-col gap-0">
      <Panel
        title={agent.name}
        media={<AgentAvatar agent={agent} activity={activity} />}
        subtitle={
          current ? (
            <button type="button" onClick={() => onSelect({ kind: "task", id: current.id })} title={current.title} className="block max-w-full truncate rounded-sm text-left hover:text-foreground hover:underline hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {step ? progressLine(step, now) : STATUS_LABEL[current.status]} · {current.title}
            </button>
          ) : (
            <span className={cn(activity === "error" && "text-destructive")}>{ACTIVITY_LABEL[activity]}</span>
          )
        }
        onBack={onBack}
        actions={
          facts ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Mehr zu ${agent.name}`}>
                  <EllipsisIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <AgentActions facts={facts} onAction={(action) => onAction(facts.person.id, action)} />
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
        flush
        tabs={step?.progress ? <StepBar step={step} /> : null}
        nav={<InspectorTabs tabs={MENU} label={`Bereiche von ${agent.name}`} />}
      >
        <TabsContent value="chat" className="h-full min-h-0">
          <AgentChat key={`${agent.id}:${scope ?? ""}`} agent={agent} projectId={scope} scopeName={scopeName} />
        </TabsContent>
        {tab === "log" ? (
          <TabsContent value="log" className="h-full min-h-0">
            <ActivityStream key={agent.id} agentId={agent.id} tasks={tasks} people={[agent]} />
          </TabsContent>
        ) : null}
        {tab === "chat" || tab === "log" ? null : (
          <TabsContent value={tab} className="h-full min-h-0 overflow-y-auto p-4">
            <div className="flex flex-col gap-5">
              {tab === "work" && step ? <StepProgress step={step} /> : null}
              {tab === "profile" ? <p className="text-sm text-muted-foreground">{agent.summary}</p> : null}
              {tab === "permissions" ? (
                <PermissionsPanel agentId={agent.id} name={agent.name} scope={scope} projects={projects} policies={policies} canManage={canManage} onChanged={onChanged} />
              ) : (
                <AgentFacts key={agent.id} agent={agent} tab={tab} />
              )}
            </div>
          </TabsContent>
        )}
      </Panel>
    </Tabs>
  );
}

/** The tabs that read the agent's configuration; it is loaded once and again after a change of the settings. */
function AgentFacts({ agent, tab }: { agent: AgentSummary; tab: Exclude<AgentTab, "chat" | "log" | "permissions"> }) {
  const [config, setConfig] = useState<AgentConfig | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    loadAgentConfig(agent.id).then(
      (loaded) => !cancelled && setConfig(loaded),
      (error: unknown) => !cancelled && setFailed(error instanceof Error ? error.message : "Konfiguration konnte nicht geladen werden."),
    );
    return () => {
      cancelled = true;
    };
  }, [agent.id, reload]);

  if (tab === "settings") return <AgentSettingsPanel agentId={agent.id} onSaved={() => setReload((count) => count + 1)} />;
  if (!config) return failed ? <p className="text-sm text-destructive">{failed}</p> : <FactsLoading />;
  return tab === "work" ? <WorkSection work={config.work} /> : <AgentConfigView config={config} />;
}

function FactsLoading() {
  return (
    <div role="status" aria-label="Wird geladen" className="flex flex-col gap-3">
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-20" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-28" />
    </div>
  );
}
