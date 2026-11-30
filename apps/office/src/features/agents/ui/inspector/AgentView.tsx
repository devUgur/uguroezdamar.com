"use client";

import { useEffect, useState } from "react";
import { cn } from "@ugur/core";
import { ChevronRightIcon } from "lucide-react";
import { Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from "@ugur/ui";
import { loadAgentConfig } from "../../actions";
import type { AgentConfig, AgentSummary, OfficeDelivery, OfficeScope, OfficeTask } from "../../types";
import { STATUS_LABEL } from "../board/board";
import { runningStep } from "../board/progress";
import { StepProgress } from "../board/StepProgress";
import { AgentAvatar } from "../hud/AgentAvatar";
import { AgentConfigView } from "../office/AgentConfigView";
import { AgentSettingsPanel } from "../office/AgentSettingsPanel";
import { WorkSection } from "../office/AgentWorkSections";
import { ACTIVITY_LABEL, type AgentLiveState } from "../office/agentState";
import { AgentChat } from "./AgentChat";
import { Panel } from "./frame";
import { AGENT_TABS, type AgentTab, type Selection } from "./selection";

interface AgentViewProps {
  agent: AgentSummary;
  state: AgentLiveState | undefined;
  scope: OfficeScope;
  scopeName: string | null;
  tasks: OfficeTask[];
  deliveries: OfficeDelivery[];
  tab: AgentTab;
  onTab: (tab: AgentTab) => void;
  onSelect: (selection: Selection) => void;
  onBack: () => void;
}

const TAB_LABEL: Record<AgentTab, string> = { chat: "Gespräch", work: "Arbeit", settings: "Einstellungen", profile: "Profil" };
const ACTIVE = new Set(["in_progress", "review", "qa"]);

/** One agent: its state and current ticket, then conversation, work, settings and profile. */
export function AgentView({ agent, state, scope, scopeName, tasks, deliveries, tab, onTab, onSelect, onBack }: AgentViewProps) {
  const activity = state?.activity ?? "idle";
  // What the agent works on right now comes first; otherwise the open ticket that is assigned to it.
  const work = deliveries.map((delivery) => ({ delivery, step: runningStep(delivery) })).find(({ step }) => step?.agentId === agent.id);
  const current = (work && tasks.find((task) => task.id === work.delivery.taskId)) ?? tasks.find((task) => task.agent?.id === agent.id && ACTIVE.has(task.status)) ?? null;
  const seen = agent.lastEventAt ? new Date(agent.lastEventAt).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : null;

  return (
    <Tabs value={tab} onValueChange={(next) => onTab(AGENT_TABS.find((entry) => entry === next) ?? "chat")} className="h-full gap-0">
      <Panel
        title={agent.name}
        media={<AgentAvatar agent={agent} activity={activity} size="lg" />}
        onBack={onBack}
        flush
        header={
          <>
            <div className="flex flex-col gap-1 px-1">
              <p className="line-clamp-2 text-sm text-muted-foreground">{agent.summary}</p>
              <p className={cn("text-xs text-muted-foreground", activity === "error" && "text-destructive")}>{[ACTIVITY_LABEL[activity], seen && `zuletzt ${seen}`].filter(Boolean).join(" · ")}</p>
            </div>
            {current ? (
              <button type="button" onClick={() => onSelect({ kind: "task", id: current.id })} className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-xs text-muted-foreground">Aktuelles Ticket · {STATUS_LABEL[current.status]}</span>
                  <span className="line-clamp-2 text-sm">{current.title}</span>
                </span>
                <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </button>
            ) : null}
            {work?.step ? <StepProgress step={work.step} /> : null}
            <div className="overflow-x-auto">
              <TabsList className="w-full min-w-max">
                {AGENT_TABS.map((entry) => (
                  <TabsTrigger key={entry} value={entry}>
                    {TAB_LABEL[entry]}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          </>
        }
      >
        <TabsContent value="chat" className="h-full min-h-0">
          <AgentChat key={`${agent.id}:${scope ?? ""}`} agent={agent} projectId={scope} scopeName={scopeName} />
        </TabsContent>
        {tab === "chat" ? null : (
          <TabsContent value={tab} className="h-full min-h-0">
            <AgentFacts key={agent.id} agent={agent} tab={tab} />
          </TabsContent>
        )}
      </Panel>
    </Tabs>
  );
}

/** The tabs that read the agent's configuration; it is loaded once and again after a change of the settings. */
function AgentFacts({ agent, tab }: { agent: AgentSummary; tab: Exclude<AgentTab, "chat"> }) {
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

  return (
    <div className="h-full overflow-y-auto p-4">
      {tab === "settings" ? <AgentSettingsPanel agentId={agent.id} onSaved={() => setReload((count) => count + 1)} /> : null}
      {tab !== "settings" && !config ? failed ? <p className="text-sm text-destructive">{failed}</p> : <FactsLoading /> : null}
      {tab === "work" && config ? <WorkSection work={config.work} /> : null}
      {tab === "profile" && config ? <AgentConfigView config={config} /> : null}
    </div>
  );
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
