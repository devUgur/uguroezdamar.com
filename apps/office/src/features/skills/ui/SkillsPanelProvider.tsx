"use client";

import type { ReactNode } from "react";
import { AgentPanelsProvider } from "@/src/ui/agentPanels";
import { AgentSkills } from "./AgentSkills";

const PANELS = { skills: AgentSkills };

/** Puts the skills tab into the agent inspector; the office layout wraps the shell with it (src/ui/agentPanels.tsx). */
export function SkillsPanelProvider({ children }: { children: ReactNode }) {
  return <AgentPanelsProvider panels={PANELS}>{children}</AgentPanelsProvider>;
}
