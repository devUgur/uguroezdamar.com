"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { AgentSummary } from "../../types";
import { OfficeSimulation, type Activity, type Caption } from "../../world/simulation";
import type { AgentLiveState } from "../office/agentState";

const NO_CAPTIONS: Readonly<Record<string, Caption>> = {};

function activitiesOf(states: Record<string, AgentLiveState>): Record<string, Activity> {
  return Object.fromEntries(Object.entries(states).map(([id, state]) => [id, state.activity]));
}

/**
 * The office in motion for these agents: one simulation that both views draw. It lasts as long as the team stays the
 * same; activities only go in, nothing is ever rebuilt because somebody starts to work.
 */
export function useOfficeSimulation(agents: AgentSummary[], states: Record<string, AgentLiveState>) {
  const team = JSON.stringify(agents.map(({ id, role, desk }) => ({ id, role, desk })));
  const latest = useRef(states);
  const simulation = useMemo(
    () => new OfficeSimulation(JSON.parse(team) as { id: string; role: string; desk: { x: number; y: number } }[], activitiesOf(latest.current), Date.now()),
    [team],
  );

  useEffect(() => {
    latest.current = states;
    for (const [id, activity] of Object.entries(activitiesOf(states))) simulation.setActivity(id, activity);
  }, [simulation, states]);

  const captions = useSyncExternalStore(simulation.subscribe, simulation.getCaptions, () => NO_CAPTIONS);
  return { simulation, captions };
}
