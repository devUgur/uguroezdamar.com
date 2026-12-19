import { readinessOf } from "../../../../lib/seat";
import type { OfficeWaits, WaitReason } from "../../../../lib/wait";
import type { OfficeScope, Seat } from "../../types";
import { seatOf } from "./seats";

/** Inside of a project in which somebody else is at work: whoever is free beside them waits for the step before theirs. */
const NOT_THEIR_TURN: WaitReason = {
  code: "dependency",
  label: "Wartet auf eine Abhängigkeit",
  text: "In diesem Projekt arbeitet gerade jemand anderes; der nächste Schritt folgt, wenn dieser fertig ist.",
};

/**
 * Why each person of the office has no work (platform masterplan, R3), by person: inside of a project that project's
 * reason, otherwise the reason of the seat for its developer and the firm's for everybody else. The caller shows it
 * only for whoever is free. A seat that cannot take a ticket has none: it says itself what it is missing.
 */
export function reasonsOf(people: readonly { id: string }[], seats: Seat[], waits: OfficeWaits | null, scope: OfficeScope): Record<string, WaitReason> {
  if (!waits) return {};
  const scoped = scope ? waits.projects.find((project) => project.id === scope) : undefined;
  const here = scoped ? (scoped.waiting ?? NOT_THEIR_TURN) : null;
  const reasons: Record<string, WaitReason> = {};
  for (const person of people) {
    const seat = seatOf(seats, person.id);
    if (seat && readinessOf(seat).state !== "ready") continue;
    const reason = here ?? seat?.idle ?? waits.idle;
    if (reason) reasons[person.id] = reason;
  }
  return reasons;
}
