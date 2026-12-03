/**
 * Who a message from the central input goes to: everybody, or the agents named. Everybody means the chef, who answers
 * or hands on (one run); every person named gets a run of its own. A developer is named by his seat.
 */
export type Recipients = "all" | readonly string[];

interface Named {
  id: string;
  name: string;
}

/** The chef takes requests nobody addressed; without one, the first of the team does. */
const LEAD = "chef";

/** The agent selected in the office, otherwise the chef. */
export function defaultRecipients(agents: readonly Named[], selectedAgent: string | null): Recipients {
  if (selectedAgent && agents.some((agent) => agent.id === selectedAgent)) return [selectedAgent];
  const lead = agents.find((agent) => agent.id === LEAD) ?? agents[0];
  return lead ? [lead.id] : [];
}

/** The agent ids, in the order of the team; unknown ids are dropped. */
export function recipientIds(recipients: Recipients, agents: readonly Named[]): string[] {
  return agents.filter((agent) => recipients === "all" || recipients.includes(agent.id)).map((agent) => agent.id);
}

/**
 * Switches one agent on or off. From "everybody" one starts a list of one: the team via the chef and agents by name
 * are different routes, and a list of everybody stays a list (one run each), as it was chosen that way.
 */
export function toggleRecipient(recipients: Recipients, id: string, agents: readonly Named[]): Recipients {
  if (recipients === "all") return [id];
  const next = recipients.includes(id) ? recipients.filter((entry) => entry !== id) : [...recipients, id];
  return recipientIds(next, agents);
}

/** In a word or two, for the button: "Alle über den Assistenten", "Assistent", "Assistent +2". */
export function recipientLabel(recipients: Recipients, agents: readonly Named[]): string {
  if (recipients === "all") return "Alle über den Assistenten";
  const names = agents.filter((agent) => recipients.includes(agent.id)).map((agent) => agent.name);
  if (!names.length) return "Niemand";
  return names.length === 1 ? (names[0] ?? "") : `${names[0]} +${names.length - 1}`;
}

/**
 * When the selection in the office changes, a single recipient follows it; a group someone put together stays.
 */
export function followSelection(recipients: Recipients, agents: readonly Named[], selectedAgent: string | null): Recipients {
  if (recipients === "all" || recipients.length > 1 || !selectedAgent) return recipients;
  return agents.some((agent) => agent.id === selectedAgent) ? [selectedAgent] : recipients;
}

/** How many runs of agents a message starts: what it costs, roughly, in tokens. */
export function runsFor(recipients: Recipients, agents: readonly Named[]): number {
  return recipients === "all" ? Math.min(1, agents.length) : recipientIds(recipients, agents).length;
}
