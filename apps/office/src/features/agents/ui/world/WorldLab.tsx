"use client";

import { useCallback, useMemo, useState } from "react";
import { Button, ThemeToggle } from "@ugur/ui";
import { TASK_STATUSES, type AgentSummary } from "../../types";
import { countByStatus } from "../board/board";
import { ACTIVITY_LABEL, type AgentActivity, type AgentLiveState } from "../office/agentState";
import { OfficeStage } from "../office/OfficeStage";
import { useOfficeSimulation } from "./useOfficeSimulation";

function sample(id: string, name: string, role: string, x: number, y: number): AgentSummary {
  return { id, name, role, summary: "", modelAlias: "", dailyBudgetUsd: 0, desk: { x, y }, lastEvent: null, lastEventAt: null, lastThreadId: null };
}

/** The team as the migrations of the API seed it. */
const TEAM = [
  sample("chef", "Chef-Agent", "ceo", 1, 1),
  sample("product-owner", "Product Owner", "product-analyst", 2, 1),
  sample("tech-lead", "Tech Lead", "tech-lead", 3, 1),
  sample("reviewer", "QA-Reviewer", "qa-reviewer", 4, 1),
  sample("developer", "Entwickler", "coding-agent", 1, 2),
  sample("devops", "DevOps", "devops-release", 2, 2),
  sample("scrum-master", "Scrum Master", "scrum-master", 3, 2),
];
const EXTRA = [1, 2, 3, 4].map((number) => sample(`dev-${number}`, `Entwickler ${number + 1}`, "coding-agent", number, 3));

const ACTIVITIES = Object.keys(ACTIVITY_LABEL) as AgentActivity[];
const COUNTS = countByStatus([]);

function everybody(activity: AgentActivity, agents: AgentSummary[], since = 0): Record<string, AgentLiveState> {
  return Object.fromEntries(agents.map(({ id }) => [id, { activity, since, bubble: "" }]));
}

/** Plays events by hand: activities per agent, handoffs, a larger team. */
export function WorldLab() {
  const [large, setLarge] = useState(false);
  const agents = useMemo(() => (large ? [...TEAM, ...EXTRA] : TEAM), [large]);
  const [states, setStates] = useState(() => everybody("idle", [...TEAM, ...EXTRA]));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { simulation, team } = useOfficeSimulation(agents, states);
  const board = useMemo(() => ({ title: `Labor (${TASK_STATUSES.length} Spalten)`, counts: COUNTS, onOpen: () => undefined }), []);
  const select = useCallback((id: string) => setSelectedId((current) => (current === id ? null : id)), []);

  return (
    <main className="flex h-dvh flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {ACTIVITIES.map((activity) => (
          <Button key={activity} variant="secondary" onClick={() => setStates((current) => (selectedId ? { ...current, [selectedId]: { activity, since: Date.now(), bubble: "" } } : everybody(activity, [...TEAM, ...EXTRA], Date.now())))}>
            {selectedId ?? "alle"}: {ACTIVITY_LABEL[activity]}
          </Button>
        ))}
        <Button variant="secondary" onClick={() => simulation.handOff("developer", "reviewer")}>
          Übergabe Entwickler → QA
        </Button>
        <Button variant="secondary" onClick={() => setLarge((value) => !value)}>
          {large ? "kleines Team" : "großes Team"}
        </Button>
        <ThemeToggle />
      </div>
      <div className="min-h-0 flex-1">
        <OfficeStage agents={agents} states={states} simulation={simulation} team={team} selectedId={selectedId} onSelect={select} fill board={board} />
      </div>
    </main>
  );
}
