"use client";

import { cn } from "@ugur/core";
import {
  ActivityIcon,
  BookOpenCheckIcon,
  BriefcaseIcon,
  EllipsisIcon,
  MessageSquareIcon,
  Settings2Icon,
  ShieldCheckIcon,
  UserRoundIcon,
} from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Tabs,
  TabsContent,
} from "@ugur/ui";
import { useAgentPanels } from "@/src/ui/agentPanels";
import type {
  AgentSummary,
  OfficeDelivery,
  OfficeScope,
  OfficeTask,
  PolicyCatalog,
  ThreadProject,
} from "../../types";
import { STATUS_LABEL } from "../board/board";
import { progressLine, runningStep } from "../board/progress";
import { StepBar, StepProgress } from "../board/StepProgress";
import { useNow } from "../board/useNow";
import {
  AgentActions,
  type AgentAction,
  type PersonFacts,
} from "../hud/AgentActions";
import { AgentAvatar } from "../hud/AgentAvatar";
import { PermissionsPanel } from "../office/PermissionsPanel";
import { ACTIVITY_LABEL, type AgentLiveState } from "../office/agentState";
import { ActivityStream } from "../stream/ActivityStream";
import { AgentChat } from "./AgentChat";
import { pickConversation, pickKey } from "./conversationPick";
import { AgentFacts } from "./AgentFacts";
import { Panel } from "./frame";
import { InspectorTabs, type InspectorTab } from "./InspectorTabs";
import {
  AGENT_TABS,
  DEFAULT_AGENT_TAB,
  type AgentTab,
  type Selection,
} from "./selection";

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
  { value: "chat", label: "Gespräche", icon: MessageSquareIcon },
  { value: "log", label: "Verlauf", icon: ActivityIcon },
  { value: "work", label: "Arbeit", icon: BriefcaseIcon },
  { value: "permissions", label: "Berechtigungen", icon: ShieldCheckIcon },
  { value: "skills", label: "Skills", icon: BookOpenCheckIcon },
  { value: "settings", label: "Einstellungen", icon: Settings2Icon },
] as const satisfies readonly InspectorTab<AgentTab>[];
const ACTIVE = new Set(["in_progress", "review", "qa"]);

/** One agent. The header is two lines, so that the conversation has the room; everything else has a tab. */
export function AgentView({
  agent,
  state,
  facts,
  scope,
  scopeName,
  tasks,
  deliveries,
  projects,
  policies,
  canManage,
  onChanged,
  tab,
  onTab,
  onSelect,
  onAction,
  onBack,
}: AgentViewProps) {
  const activity = state?.activity ?? "idle";
  // What the agent works on right now comes first; otherwise the open ticket that is assigned to it.
  const work = deliveries
    .map((delivery) => ({ delivery, step: runningStep(delivery) }))
    .find(({ step }) => step?.agentId === agent.id);
  const current =
    (work && tasks.find((task) => task.id === work.delivery.taskId)) ??
    tasks.find(
      (task) => task.agent?.id === agent.id && ACTIVE.has(task.status),
    ) ??
    null;
  const step = work?.step ?? null;
  // Skills come from their own feature through the slot (src/ui/agentPanels.tsx); without it the tab is not there.
  const { skills: Skills } = useAgentPanels();
  const menu = Skills ? MENU : MENU.filter((entry) => entry.value !== "skills");
  const now = useNow(step !== null);

  return (
    <Tabs
      value={tab}
      onValueChange={(next) =>
        onTab(AGENT_TABS.find((entry) => entry === next) ?? DEFAULT_AGENT_TAB)
      }
      orientation="vertical"
      className="h-full flex-col gap-0"
    >
      <Panel
        title={agent.name}
        media={<AgentAvatar agent={agent} activity={activity} />}
        subtitle={
          current ? (
            <button
              type="button"
              onClick={() => onSelect({ kind: "task", id: current.id })}
              title={current.title}
              className="block max-w-full truncate rounded-sm text-left hover:text-foreground hover:underline hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {step ? progressLine(step, now) : STATUS_LABEL[current.status]} ·{" "}
              {current.title}
            </button>
          ) : (
            <span className={cn(activity === "error" && "text-destructive")} title={activity === "idle" ? facts?.reason?.text : undefined}>
              {activity === "idle" && facts?.reason ? `${ACTIVITY_LABEL.idle} · ${facts.reason.label}` : ACTIVITY_LABEL[activity]}
            </span>
          )
        }
        onBack={onBack}
        actions={
          facts ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Mehr zu ${agent.name}`}
                >
                  <EllipsisIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <AgentActions
                  facts={facts}
                  onAction={(action) => onAction(facts.person.id, action)}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
        flush
        tabs={step?.progress ? <StepBar step={step} /> : null}
        nav={<InspectorTabs tabs={menu} label={`Bereiche von ${agent.name}`} />}
      >
        <TabsContent value="chat" className="h-full min-h-0">
          <AgentChat
            key={`${agent.id}:${scope ?? ""}`}
            agent={agent}
            projectId={scope}
            scopeName={scopeName}
            pulse={`${activity}:${state?.since ?? 0}`}
          />
        </TabsContent>
        {tab === "log" ? (
          <TabsContent value="log" className="h-full min-h-0">
            <ActivityStream
              key={agent.id}
              agentId={agent.id}
              projectId={scope}
              scopeName={scopeName}
              tasks={tasks}
              people={[agent]}
              onOpen={(run) => {
                // Read and answered where the agent's conversations are: the tab beside, with this one in sight.
                pickConversation(pickKey(agent.id, null, scope), run.threadId);
                onTab("chat");
              }}
            />
          </TabsContent>
        ) : null}
        {tab === "chat" || tab === "log" ? null : (
          <TabsContent
            value={tab}
            className="h-full min-h-0 overflow-y-auto p-4"
          >
            <div className="flex flex-col gap-5">
              {tab === "work" && step ? <StepProgress step={step} /> : null}
              {tab === "profile" ? (
                <p className="text-sm text-muted-foreground">{agent.summary}</p>
              ) : null}
              {tab === "skills" ? (
                Skills ? (
                  <Skills
                    key={agent.id}
                    agentId={agent.id}
                    agentName={agent.name}
                    projectId={scope}
                    canManage={canManage}
                  />
                ) : null
              ) : tab === "permissions" ? (
                <PermissionsPanel
                  agentId={agent.id}
                  name={agent.name}
                  scope={scope}
                  projects={projects}
                  policies={policies}
                  canManage={canManage}
                  onChanged={onChanged}
                />
              ) : (
                <AgentFacts key={agent.id} agentId={agent.id} tab={tab} />
              )}
            </div>
          </TabsContent>
        )}
      </Panel>
    </Tabs>
  );
}
