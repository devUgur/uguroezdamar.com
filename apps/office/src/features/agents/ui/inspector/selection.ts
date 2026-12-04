/**
 * What the inspector shows. It lives in the address (?select=agent:developer&tab=settings), so a link leads to exactly
 * one place and the back button works.
 */
export type Selection =
  | { kind: "usage" | "activity" | "work" | "approvals" | "autonomy" | "initiatives" }
  | { kind: "new-task" | "new-initiative" | "send-work" }
  | { kind: "agent" | "task" | "initiative" | "seat"; id: string };

export const AGENT_TABS = ["chat", "log", "work", "permissions", "skills", "settings", "profile"] as const;
export type AgentTab = (typeof AGENT_TABS)[number];

/** Where a person opens when nothing else was chosen: who the agent is. It is the one tab the address leaves out. */
export const DEFAULT_AGENT_TAB: AgentTab = "profile";

/** A selection with the tabs of a person: an agent, or the developer at a seat. */
export function hasAgentTabs(selection: Selection | null): boolean {
  return selection?.kind === "agent" || selection?.kind === "seat";
}

/**
 * The tab a new selection opens on: the one asked for (a menu's "Gespräch", a desk's workplace), else the tab last used
 * on a person, so clicking from one agent to the next keeps the place (03.12.2026). Null for a selection without tabs.
 */
export function tabFor(next: Selection | null, asked: AgentTab | undefined, last: AgentTab): AgentTab | null {
  return hasAgentTabs(next) ? (asked ?? last) : null;
}

/** The middle of the office: the world, or what lies over it in full width. */
export type MainView = "world" | "board" | "projects" | "chats";

const AREAS = ["usage", "activity", "work", "approvals", "autonomy", "initiatives"] as const;
/** "cloud" or "node:<id>" (GET /api/seats). */
const SEAT = /^(?:cloud|node:[A-Za-z0-9-]{1,60})$/;
const ID = /^[A-Za-z0-9-]{1,60}$/;

interface Query {
  get(name: string): string | null;
}

export function parseSelection(query: Query): Selection | null {
  const value = query.get("select");
  if (!value) {
    // Links from before the inspector (portal: ?agent=chef).
    const agent = query.get("agent");
    return agent && ID.test(agent) ? { kind: "agent", id: agent } : null;
  }
  const area = AREAS.find((entry) => entry === value);
  if (area) return { kind: area };
  if (value === "task:new") return { kind: "new-task" };
  if (value === "initiative:new") return { kind: "new-initiative" };
  if (value === "work:new") return { kind: "send-work" };
  if (value.startsWith("seat:") && SEAT.test(value.slice(5))) return { kind: "seat", id: value.slice(5) };
  const [kind, id = ""] = value.split(":");
  if ((kind === "agent" || kind === "task" || kind === "initiative") && ID.test(id)) return { kind, id };
  return null;
}

export function selectionValue(selection: Selection): string {
  if (selection.kind === "new-task") return "task:new";
  if (selection.kind === "new-initiative") return "initiative:new";
  if (selection.kind === "send-work") return "work:new";
  return "id" in selection ? `${selection.kind}:${selection.id}` : selection.kind;
}

export function parseTab(query: Query): AgentTab {
  return AGENT_TABS.find((tab) => tab === query.get("tab")) ?? DEFAULT_AGENT_TAB;
}

export function parseMainView(query: Query): MainView {
  const view = query.get("view");
  return view === "board" || view === "projects" || view === "chats" ? view : "world";
}

/** The open conversation of the chats. */
export function parseThread(query: Query): string | null {
  const thread = query.get("thread");
  return thread && ID.test(thread) ? thread : null;
}
