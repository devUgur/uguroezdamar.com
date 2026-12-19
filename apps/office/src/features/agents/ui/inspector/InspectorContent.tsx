"use client";

import { memo } from "react";
import type { AgentSummary, Approval, OfficeBoard, OfficeScope, OfficeTask, Seat, ThreadProject } from "../../types";
import { STATUS_LABEL } from "../board/board";
import { NewTaskForm } from "../board/NewTaskForm";
import { TaskDetail } from "../board/TaskDetail";
import { InitiativeDetail } from "../initiatives/InitiativeDetail";
import { NewInitiativeForm } from "../initiatives/NewInitiativeForm";
import { SendToWorkForm } from "../work/SendToWorkForm";
import { phaseOf } from "../initiatives/phase";
import type { AgentLiveState } from "../office/agentState";
import type { AgentAction, PersonFacts } from "../hud/AgentActions";
import { DEVELOPER, personOf } from "../office/seats";
import { ActivityStream } from "../stream/ActivityStream";
import { AgentView } from "./AgentView";
import { ApprovalsView } from "./ApprovalsView";
import { AutonomyView } from "./AutonomyView";
import { Panel } from "./frame";
import { InitiativesView } from "./InitiativesView";
import { SeatView } from "./SeatView";
import type { AgentTab, Selection } from "./selection";
import { UsageView } from "./UsageView";
import { WorkView } from "./WorkView";

interface InspectorContentProps {
  selection: Selection;
  tab: AgentTab;
  title: string;
  scope: OfficeScope;
  board: OfficeBoard;
  /** The scope's tasks as the board shows them. */
  tasks: OfficeTask[];
  approvals: Approval[];
  projects: ThreadProject[];
  agents: AgentSummary[];
  /** Who is seen in the world: the agents, with one developer per seat. */
  people: AgentSummary[];
  team: PersonFacts[];
  states: Record<string, AgentLiveState>;
  canManage: boolean;
  onSelect: (selection: Selection | null, tab?: AgentTab) => void;
  onTab: (tab: AgentTab) => void;
  onBoard: () => void;
  onAction: (personId: string, action: AgentAction) => void;
  onDecided: (approvalId: string) => void;
  onChanged: () => void;
}

/** The view of the inspector for what is selected. */
export const InspectorContent = memo(function InspectorContent({ selection, tab, title, scope, board, tasks, approvals, projects, agents, people, team, states, canManage, onSelect, onTab, onBoard, onAction, onDecided, onChanged }: InspectorContentProps) {
  const back = () => onSelect(null);
  const projectName = (id: string | null) => projects.find((project) => project.id === id)?.name ?? id ?? "ohne Projekt";
  const seatView = (seat: Seat) => {
    const facts = team.find(({ person }) => person.id === seat.occupant.id);
    return (
      <SeatView
        seat={seat}
        person={people.find((person) => person.id === seat.occupant.id) ?? null}
        developer={agents.find((entry) => entry.id === DEVELOPER) ?? null}
        state={facts ? { activity: facts.activity, since: 0, bubble: "" } : undefined}
        scope={scope}
        scopeName={scope ? projectName(scope) : null}
        tasks={board.tasks}
        tab={tab}
        onTab={onTab}
        deliveries={board.deliveries}
        projects={projects}
        policies={board.policies}
        canManage={canManage}
        onChanged={onChanged}
        projectName={projectName}
        onSelect={onSelect}
        onBack={back}
      />
    );
  };

  switch (selection.kind) {
    case "usage":
      return <UsageView scope={scope} usage={board.usage} projects={projects} onBack={back} />;
    case "activity":
      return (
        <Panel title="Verlauf" kicker="Alles, was die Agenten tun" onBack={back} flush>
          <ActivityStream projectId={scope} scopeName={scope ? projectName(scope) : null} tasks={board.tasks} people={people} seats={board.seats} />
        </Panel>
      );
    case "work":
      return <WorkView title={title} tasks={tasks} projects={projects} company={scope === null} onBoard={onBoard} onSelect={onSelect} onBack={back} />;
    case "approvals":
      return <ApprovalsView title={title} approvals={approvals} people={people} seats={board.seats} tasks={board.tasks} projects={projects} onSelect={onSelect} onDecided={onDecided} onBack={back} />;
    case "autonomy":
      return <AutonomyView scope={scope} projects={projects} policies={board.policies} canManage={canManage} onBack={back} />;
    case "initiatives":
      return <InitiativesView scope={scope} initiatives={board.initiatives} projects={projects} onSelect={onSelect} onBack={back} />;
    case "new-task":
      return (
        <Panel title="Neue Aufgabe" kicker={title} onBack={back}>
          <NewTaskForm
            key={scope ?? ""}
            projects={projects}
            scope={scope}
            onCancel={() => onSelect({ kind: "work" })}
            onCreated={() => {
              onChanged();
              onSelect({ kind: "work" });
            }}
          />
        </Panel>
      );
    case "new-initiative":
      return (
        <Panel title="Neues Vorhaben" kicker={title} onBack={back}>
          <NewInitiativeForm
            scope={scope}
            projects={projects}
            onCreated={() => {
              onChanged();
              onSelect({ kind: "initiatives" });
            }}
          />
        </Panel>
      );
    case "send-work":
      return (
        <Panel title="An die Arbeit schicken" kicker={title} onBack={back}>
          <SendToWorkForm
            key={scope ?? ""}
            scope={scope}
            projects={projects}
            initiatives={board.initiatives}
            onSent={() => {
              onChanged();
              onSelect({ kind: "initiatives" });
            }}
          />
        </Panel>
      );
    case "agent": {
      const agent = agents.find((entry) => entry.id === selection.id);
      if (!agent) return <Missing what="Agent" onBack={back} />;
      // "The developer" is one person per seat: all but the profile of the role is shown at the seat of who stands for
      // him, so a conversation from here never lands with another developer than the one in view.
      const at = agent.id === DEVELOPER && tab !== "profile" ? board.seats.find((seat) => seat.occupant.id === personOf(board.seats, DEVELOPER)) : undefined;
      if (at) return seatView(at);
      return <AgentView projects={projects} policies={board.policies} canManage={canManage} onChanged={onChanged} agent={agent} state={states[agent.id]} facts={team.find(({ person }) => person.id === personOf(board.seats, agent.id)) ?? null} onAction={onAction} scope={scope} scopeName={scope ? projectName(scope) : null} tasks={board.tasks} deliveries={board.deliveries} tab={tab} onTab={onTab} onSelect={onSelect} onBack={back} />;
    }
    case "seat": {
      const seat = board.seats.find((entry) => entry.id === selection.id);
      if (!seat) return <Missing what="Arbeitsplatz" onBack={back} />;
      return seatView(seat);
    }
    case "task": {
      const task = board.tasks.find((entry) => entry.id === selection.id);
      if (!task) return <Missing what="Aufgabe" onBack={back} />;
      return (
        <Panel title={task.title} kicker={[task.key, STATUS_LABEL[task.status], projectName(task.projectId)].filter(Boolean).join(" · ")} onBack={back}>
          <TaskDetail key={task.id} task={task} agents={agents} delivery={board.deliveries.find((delivery) => delivery.taskId === task.id) ?? null} onChanged={onChanged} />
        </Panel>
      );
    }
    case "initiative": {
      const initiative = board.initiatives.find((entry) => entry.id === selection.id);
      if (!initiative) return <Missing what="Vorhaben" onBack={back} />;
      return (
        <Panel title={initiative.title} kicker={`Vorhaben · ${projectName(initiative.projectId)} · ${phaseOf(initiative).text}`} onBack={back}>
          <InitiativeDetail key={initiative.id} initiative={initiative} agents={agents} onChanged={onChanged} />
        </Panel>
      );
    }
  }
});

function Missing({ what, onBack }: { what: string; onBack: () => void }) {
  return (
    <Panel title="Nicht gefunden" kicker={what} onBack={onBack}>
      <p className="text-sm text-muted-foreground">Das gibt es hier nicht (mehr).</p>
    </Panel>
  );
}
