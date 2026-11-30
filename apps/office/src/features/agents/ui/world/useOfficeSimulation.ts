"use client";

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { AgentSummary } from "../../types";
import { OfficeSimulation, type Activity, type Caption } from "../../world/simulation";
import type { AgentLiveState } from "../office/agentState";

interface Member {
  id: string;
  role: string;
  desk: { x: number; y: number };
}

function activitiesOf(states: Record<string, AgentLiveState>): Record<string, Activity> {
  return Object.fromEntries(Object.entries(states).map(([id, state]) => [id, state.activity]));
}

/**
 * The office in motion for these agents: one simulation that both views draw. It lasts as long as the team stays the
 * same; activities only go in, nothing is ever rebuilt because somebody starts to work.
 */
export function useOfficeSimulation(agents: AgentSummary[], states: Record<string, AgentLiveState>) {
  const key = JSON.stringify(agents.map(({ id, role, desk }) => ({ id, role, desk })));
  const team = useMemo(() => JSON.parse(key) as Member[], [key]);
  const latest = useRef(states);
  const simulation = useMemo(() => new OfficeSimulation(team, activitiesOf(latest.current), Date.now()), [team]);

  useEffect(() => {
    latest.current = states;
    for (const [id, activity] of Object.entries(activitiesOf(states))) simulation.setActivity(id, activity);
  }, [simulation, states]);

  return { simulation, team };
}

/** What one agent is doing, for whoever shows it. Only that component renders when it changes. */
export function useCaption(simulation: OfficeSimulation, agentId: string): Caption | undefined {
  const read = useCallback(() => simulation.getCaptions()[agentId], [simulation, agentId]);
  return useSyncExternalStore(simulation.subscribe, read, () => undefined);
}
