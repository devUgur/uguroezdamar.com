/**
 * A person of the office as an id: an agent ("chef"), or the developer of one seat ("developer@cloud",
 * "developer@node:<id>", as GET /api/seats names them). The cloud's developer is the one without a machine.
 */
export function addressOf(personId: string): { agentId: string; seatId: string | null } {
  const at = personId.indexOf("@");
  if (at < 0) return { agentId: personId, seatId: null };
  const seat = personId.slice(at + 1);
  return { agentId: personId.slice(0, at), seatId: seat === "cloud" ? null : seat };
}
