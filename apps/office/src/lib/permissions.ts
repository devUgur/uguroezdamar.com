/**
 * Who may do what without the owner (GET /api/policies, ADR 0040 and 0054), in the words of the office. Two things
 * decide: the level of a project is the frame for the whole team, and a limit for one employee can only narrow it.
 * What an employee can do at all follows from the tools of the role. The inspector and the settings read it here.
 */
import type { Mode } from "./mode";

export type Level = "manual" | "balanced" | "high" | "max";
export const LEVELS: readonly Level[] = ["manual", "balanced", "high", "max"];

export interface PolicyClass {
  id: string;
  label: string;
  levels: Record<Level, "allow" | "approve">;
  hard: boolean;
  /** What an approval of the owner in advance replaces, for a class that is his at every level (S6). */
  frame?: string;
  /** The frame is built: the approval it names exists (S7: the plan of a run of the project factory). */
  framed?: boolean;
}

export interface Automation {
  id: string;
  label: string;
  from: Level;
  below: string;
  never: string | null;
}

export interface AgentLimit {
  agentId: string;
  /** null: in every project. */
  projectId: string | null;
  level: Level;
  version: number;
}

export interface Policies {
  levels: Level[];
  classes: PolicyClass[];
  /** `mode` and `ownerMerges` are missing from an API before the structure plan's S1. */
  projects: { projectId: string; level: Level; version: number; updatedBy: string | null; mode?: Mode; ownerMerges?: boolean }[];
  /** Missing from an API before ADR 0054. */
  automations?: Automation[];
  agents?: { id: string; classes: string[] }[];
  limits?: AgentLimit[];
}

export const LEVEL: Record<Level, { label: string; hint: string }> = {
  manual: { label: "Manuell", hint: "Jede schreibende Aktion wartet auf dich." },
  balanced: { label: "Ausgewogen", hint: "Deine Rechner setzen Tickets um und committen auf Arbeitszweige; Pull Requests warten auf dich." },
  high: { label: "Hoch", hint: "Auch Pull Requests laufen allein; mergen tust du." },
  max: { label: "Maximal", hint: "Alles innerhalb der festen Grenzen läuft allein, bis zum Merge." },
};

const rank = (level: Level) => LEVELS.indexOf(level);
const stricter = (a: Level, b: Level): Level => (rank(a) <= rank(b) ? a : b);

/** The limit that counts for an agent in a project: the one for the project before the one for all. */
export function limitOf(policies: Policies, agentId: string, projectId: string): AgentLimit | null {
  const own = (policies.limits ?? []).filter((limit) => limit.agentId === agentId);
  return own.find((limit) => limit.projectId === projectId) ?? own.find((limit) => limit.projectId === null) ?? null;
}

export interface ProjectPermissions {
  projectId: string;
  /** The level of the project, for everybody. */
  projectLevel: Level;
  projectVersion: number;
  /** The level this agent works with here. */
  level: Level;
  /** Set where the agent is held below the project. */
  limitedBy: "project" | "all" | null;
  /** What the agent does by itself, what waits for the owner at this level, and what always does. */
  alone: string[];
  asks: string[];
  always: string[];
  /** What the platform does around this agent from a level on. */
  automations: { id: string; label: string; on: boolean; note: string }[];
}

/** The automations that are about one agent: local work is the developer's, the merge follows the reviewer's verdict. */
const AUTOMATION_OF: Record<string, string> = { local: "developer" };

/** What one agent may do in one project. */
export function permissionsIn(policies: Policies, agentId: string, projectId: string): ProjectPermissions | null {
  const project = policies.projects.find((entry) => entry.projectId === projectId);
  if (!project) return null;
  const limit = limitOf(policies, agentId, projectId);
  const level = limit ? stricter(project.level, limit.level) : project.level;
  // An API that does not say what the agent can do: every class, as before.
  const reach = policies.agents?.find((agent) => agent.id === agentId)?.classes ?? policies.classes.map((rule) => rule.id);
  const mine = policies.classes.filter((rule) => reach.includes(rule.id));
  return {
    projectId,
    projectLevel: project.level,
    projectVersion: project.version,
    level,
    limitedBy: limit && level !== project.level ? (limit.projectId ? "project" : "all") : null,
    alone: mine.filter((rule) => !rule.hard && rule.levels[level] === "allow").map((rule) => rule.label),
    asks: mine.filter((rule) => !rule.hard && rule.levels[level] === "approve").map((rule) => rule.label),
    always: mine.filter((rule) => rule.hard).map((rule) => rule.label),
    automations: (policies.automations ?? [])
      .filter((rule) => AUTOMATION_OF[rule.id] === agentId)
      .map((rule) => {
        const on = rank(level) >= rank(rule.from);
        return { id: rule.id, label: rule.label, on, note: on ? (rule.never ?? "") : `Ab Stufe „${LEVEL[rule.from].label}“. ${rule.below}` };
      }),
  };
}

/** Whether the agent can change anything outside the platform at all; who only reads needs no limit. */
export function writes(policies: Policies, agentId: string): boolean {
  const reach = policies.agents?.find((agent) => agent.id === agentId)?.classes;
  return !reach || reach.some((id) => id !== "read" && id !== "work");
}
