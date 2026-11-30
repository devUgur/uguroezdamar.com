"use client";

import { useEffect, useState } from "react";
import { cn } from "@ugur/core";
import { loadAgentConfig } from "../../actions";
import type { AgentConfig, AgentSummary, OfficeDelivery, OfficeScope, OfficeTask } from "../../types";
import { STATUS_LABEL } from "../board/board";
import { runningStep } from "../board/progress";
import { StepProgress } from "../board/StepProgress";
import { AgentConfigView } from "../office/AgentConfigView";
import { AgentSettingsPanel } from "../office/AgentSettingsPanel";
import { WorkSection } from "../office/AgentWorkSections";
import { ACTIVITY_LABEL, type AgentLiveState } from "../office/agentState";
import { ActivityDot } from "./ActivityDot";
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

  return (
    <Panel
      title={agent.name}
      onBack={onBack}
      flush
      header={
        <>
          <p className="line-clamp-2 text-sm text-muted-foreground">{agent.summary}</p>
          <p className={cn("flex flex-wrap items-center gap-2 text-xs text-muted-foreground", activity === "error" && "text-destructive")}>
            <ActivityDot activity={activity} />
            {ACTIVITY_LABEL[activity]}
            {agent.lastEventAt ? <span>· zuletzt {new Date(agent.lastEventAt).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}</span> : null}
          </p>
          {current ? (
            <button type="button" onClick={() => onSelect({ kind: "task", id: current.id })} className="flex flex-col gap-0.5 rounded-md border border-border bg-card px-3 py-2 text-left transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="text-xs text-muted-foreground">Aktuelles Ticket · {STATUS_LABEL[current.status]}</span>
              <span className="line-clamp-2 text-sm">{current.title}</span>
            </button>
          ) : null}
          {work?.step ? <StepProgress step={work.step} /> : null}
          <div role="tablist" aria-label={`Ansichten von ${agent.name}`} className="-mb-3 flex gap-4 overflow-x-auto">
            {AGENT_TABS.map((entry) => (
              <button
                key={entry}
                type="button"
                role="tab"
                id={`agent-tab-${entry}`}
                aria-selected={entry === tab}
                aria-controls="agent-tabpanel"
                tabIndex={entry === tab ? 0 : -1}
                onClick={() => onTab(entry)}
                onKeyDown={(event) => {
                  const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                  if (!step) return;
                  event.preventDefault();
                  const next = AGENT_TABS[(AGENT_TABS.indexOf(entry) + step + AGENT_TABS.length) % AGENT_TABS.length]!;
                  onTab(next);
                  document.getElementById(`agent-tab-${next}`)?.focus();
                }}
                className={cn("border-b-2 pb-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", entry === tab ? "border-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
              >
                {TAB_LABEL[entry]}
              </button>
            ))}
          </div>
        </>
      }
    >
      <div role="tabpanel" id="agent-tabpanel" aria-labelledby={`agent-tab-${tab}`} className="h-full min-h-0">
        {tab === "chat" ? <AgentChat key={`${agent.id}:${scope ?? ""}`} agent={agent} projectId={scope} scopeName={scopeName} /> : <AgentFacts key={agent.id} agent={agent} tab={tab} />}
      </div>
    </Panel>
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
      {tab !== "settings" && !config ? <p className="text-sm text-muted-foreground">{failed ?? "Wird geladen …"}</p> : null}
      {tab === "work" && config ? <WorkSection work={config.work} /> : null}
      {tab === "profile" && config ? <AgentConfigView config={config} /> : null}
    </div>
  );
}
