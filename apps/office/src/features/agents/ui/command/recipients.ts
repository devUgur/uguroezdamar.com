/** Who a message from the central input goes to: everybody, or the agents named. */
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

/** Switches one agent on or off; everybody but one is a list, and a full list is everybody. */
export function toggleRecipient(recipients: Recipients, id: string, agents: readonly Named[]): Recipients {
  const current = recipientIds(recipients, agents);
  const next = current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id];
  return agents.length > 1 && next.length === agents.length ? "all" : recipientIds(next, agents);
}

/** In a word or two, for the button: "Alle (5)", "Chef-Agent", "Chef-Agent +2". */
export function recipientLabel(recipients: Recipients, agents: readonly Named[]): string {
  if (recipients === "all") return `Alle (${agents.length})`;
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
