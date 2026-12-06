"use client";

import {
  createContext,
  useContext,
  type ComponentType,
  type ReactNode,
} from "react";

/** What a panel of another feature gets from the inspector: the agent, the project in view, and who looks. */
export interface AgentPanelProps {
  agentId: string;
  agentName: string;
  /** The project the office is scoped to; null for the whole firm. */
  projectId: string | null;
  canManage: boolean;
}

/**
 * Tabs of the agent inspector that belong to other features. A feature imports no other feature (AGENTS.md), so the
 * inspector (features/agents) only knows this slot; a feature fills it with a provider, and the office layout puts
 * that provider around the shell. Today: the skills of an agent (features/skills, ADR 0068).
 */
export interface AgentPanels {
  skills?: ComponentType<AgentPanelProps>;
}

const Panels = createContext<AgentPanels>({});

export function AgentPanelsProvider({
  panels,
  children,
}: {
  panels: AgentPanels;
  children: ReactNode;
}) {
  const outer = useContext(Panels);
  return (
    <Panels.Provider value={{ ...outer, ...panels }}>
      {children}
    </Panels.Provider>
  );
}

export function useAgentPanels(): AgentPanels {
  return useContext(Panels);
}
