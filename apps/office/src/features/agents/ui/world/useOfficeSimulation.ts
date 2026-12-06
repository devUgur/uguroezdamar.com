"use client";

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { AgentSummary } from "../../types";
import { NO_EQUIPMENT, type Equipment } from "../../world/floorplan";
import { OfficeSimulation, type Caption } from "../../world/simulation";
import type { AgentLiveState } from "../office/agentState";

const NOBODY: readonly string[] = [];

interface Member {
  id: string;
  role: string;
  desk: { x: number; y: number };
}

/**
 * The office in motion for these agents: one simulation that both views draw. It lasts as long as the team stays the
 * same; activities only go in, nothing is ever rebuilt because somebody starts to work.
 */
export function useOfficeSimulation(agents: AgentSummary[], states: Record<string, AgentLiveState>, absent: readonly string[] = NOBODY, equipment: Equipment = NO_EQUIPMENT) {
  const key = JSON.stringify(agents.map(({ id, role, desk }) => ({ id, role, desk })));
  const team = useMemo(() => JSON.parse(key) as Member[], [key]);
  // Rooms are built anew only when the number of racks or binders changes, not with every state of a service.
  const { services, repositories, models } = equipment;
  const latest = useRef(states);
  const simulation = useMemo(() => new OfficeSimulation(team, latest.current, Date.now(), { services, repositories, models }), [team, services, repositories, models]);

  useEffect(() => {
    latest.current = states;
    for (const [id, { activity, since }] of Object.entries(states)) simulation.setActivity(id, activity, since || undefined);
  }, [simulation, states]);

  useEffect(() => {
    for (const { id } of team) simulation.setPresent(id, !absent.includes(id));
  }, [simulation, team, absent]);

  return { simulation, team };
}

/** What one agent is doing, for whoever shows it. Only that component renders when it changes. */
export function useCaption(simulation: OfficeSimulation, agentId: string): Caption | undefined {
  const read = useCallback(() => simulation.getCaptions()[agentId], [simulation, agentId]);
  return useSyncExternalStore(simulation.subscribe, read, () => undefined);
}
