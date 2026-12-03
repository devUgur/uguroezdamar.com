/**
 * Which conversation of an agent the inspector shows, picked in its list or from the Verlauf, for this visit: per
 * agent, machine and scope, so switching tabs or coming back keeps it. Nothing picked: the newest.
 */
const picks = new Map<string, string>();

export function pickKey(agentId: string, seatId: string | null, scope: string | null): string {
  return `${agentId}|${seatId ?? ""}|${scope ?? ""}`;
}

export function pickedConversation(key: string): string | null {
  return picks.get(key) ?? null;
}

export function pickConversation(key: string, threadId: string | null): void {
  if (threadId) picks.set(key, threadId);
  else picks.delete(key);
}
