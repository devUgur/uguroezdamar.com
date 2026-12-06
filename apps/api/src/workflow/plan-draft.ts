import { z } from "zod";

/**
 * The whole plan of an initiative as one structured answer (ADR 0058, B3). The planner sends it once with plan_submit
 * instead of one tool call per ticket and sprint: each of those calls re-read the whole context. Tickets refer to each
 * other by short keys the planner chooses; the platform turns them into IDs.
 */
const key = () => z.string().trim().min(1).max(24);

export const PLAN_TICKET = z.object({
  key: key(),
  title: z.string().trim().min(3).max(200),
  kind: z.enum(["story", "task"]),
  description: z.string().trim().min(10),
  acceptanceCriteria: z.array(z.string().trim().min(3)).min(1),
  role: z.enum(["developer", "devops"]).optional(),
  points: z.number().min(0.5).max(5),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  dependsOn: z.array(key()).optional(),
  areas: z.array(z.string().trim().min(1).max(120)).min(1).max(12),
});

export const PLAN_DRAFT = z.object({
  epics: z
    .array(z.object({ key: key(), title: z.string().trim().min(3).max(200), goal: z.string().trim().min(10), tickets: z.array(PLAN_TICKET).min(1) }))
    .min(1)
    .max(12),
  sprints: z.array(z.object({ name: z.string().trim().min(2).max(120), goal: z.string().trim().min(10).max(200), tickets: z.array(key()).min(1).max(20) })).min(1).max(12),
});

export type PlanDraft = z.output<typeof PLAN_DRAFT>;

/** At most this many tickets in one plan: more is a second initiative, not a longer plan. */
export const PLAN_TICKETS = 60;

/**
 * What is wrong with a plan beyond its shape, in the words the planner reads: unknown or doubled keys, cycles, a ticket
 * in no sprint or in two, a dependency in a later sprint, a criterion only Ugur can meet. Empty when the plan can be filed.
 */
export function planProblems(plan: PlanDraft): string[] {
  const problems: string[] = [];
  const tickets = plan.epics.flatMap((epic) => epic.tickets);
  if (tickets.length > PLAN_TICKETS) problems.push(`${tickets.length} Tickets; höchstens ${PLAN_TICKETS} je Vorhaben. Teile das Vorhaben.`);
  const keys = [...plan.epics.map((epic) => epic.key), ...tickets.map((ticket) => ticket.key)];
  const doubled = keys.filter((value, index) => keys.indexOf(value) !== index);
  if (doubled.length) problems.push(`Schlüssel doppelt: ${[...new Set(doubled)].join(", ")}`);
  const known = new Set(tickets.map((ticket) => ticket.key));
  for (const ticket of tickets) {
    const unknown = (ticket.dependsOn ?? []).filter((dependency) => !known.has(dependency));
    if (unknown.length) problems.push(`${ticket.key} hängt von unbekannten Tickets ab: ${unknown.join(", ")}`);
    if (ticket.dependsOn?.includes(ticket.key)) problems.push(`${ticket.key} hängt von sich selbst ab.`);
  }
  const sprintOf = new Map<string, number>();
  plan.sprints.forEach((sprint, index) => {
    for (const ticket of sprint.tickets) {
      if (!known.has(ticket)) problems.push(`Sprint „${sprint.name}“ nennt ein unbekanntes Ticket: ${ticket}`);
      else if (sprintOf.has(ticket)) problems.push(`${ticket} liegt in zwei Sprints.`);
      else sprintOf.set(ticket, index);
    }
  });
  const outside = tickets.filter((ticket) => !sprintOf.has(ticket.key)).map((ticket) => ticket.key);
  if (outside.length) problems.push(`In keinem Sprint: ${outside.join(", ")}. Jedes Ticket liegt in genau einem Sprint.`);
  for (const ticket of tickets) {
    for (const dependency of ticket.dependsOn ?? []) {
      const own = sprintOf.get(ticket.key);
      const theirs = sprintOf.get(dependency);
      if (own !== undefined && theirs !== undefined && theirs > own) problems.push(`${ticket.key} braucht ${dependency}, das erst in einem späteren Sprint liegt.`);
    }
  }
  const cycle = findCycle(tickets);
  if (cycle) problems.push(`Abhängigkeiten im Kreis: ${cycle.join(" → ")}`);
  const owners = tickets.flatMap((ticket) =>
    ticket.acceptanceCriteria.flatMap((criterion) => {
      const why = ownerOnly(criterion);
      return why ? [`${ticket.key}: „${criterion.length > 90 ? `${criterion.slice(0, 89)}…` : criterion}“ ${why}.`] : [];
    }),
  );
  if (owners.length) problems.push(`${owners.slice(0, 4).join(" ")} ${OWNER_ONLY_HELP}`);
  return problems;
}

/**
 * Work only Ugur can do, written as an acceptance criterion (05.12.2026). UGR-11 was to find a hang with measurements
 * in Safari's Web Inspector on his iPhone: the team could not take them, its QA could not confirm them, and the ticket
 * waited for him after every round. A ticket is finished by the team alone; what only Ugur can check stands in the
 * description as "Bei der Abnahme durch Ugur:", and what he has to supply is asked before (ask_owner).
 */
// Only a check or a delivery of his counts: "Merge durch Ugur" or "PR durch Ugur" describe the way of working, which
// the team meets by not merging (calibrated on the 122 criteria on dev, 05.12.2026).
const CHECK_BY_OWNER = /\b(?:Abnahme|Prüfung|Sichtprüfung|Messung|Bestätigung|Protokoll|Test|Einschätzung)\s+(?:durch|von)\s+(?:Ugur|dem Owner)\b/i;
const DONE_BY_OWNER = /\b(?:durch|von)\s+(?:Ugur|dem Owner)\s+(?:[^\s.;,]+\s+){0,3}?(?:gemessen|bestätigt|geprüft|getestet|protokolliert|abgenommen|geliefert|ausgeführt|durchgeführt)\b/i;
const OWNER_DOES = /\b(?:Ugur|der Owner)\b[^.;,]{0,40}?\b(?:misst|messen|exportiert|fotografiert|bestätigt|prüft|testet|liefert|protokolliert|meldet|probiert|abnimmt)\b/i;
const ON_DEVICE = /\b(?:iPhone|iPad|Android|am Gerät|auf dem Gerät|echten Gerät|Web Inspector)\b/i;
const MEASURED = /\b(?:gemessen\w*|Messwert\w*|Messung\w*)/i;

/** Why the team cannot meet this criterion alone, or null. */
export function ownerOnly(criterion: string): string | null {
  if (CHECK_BY_OWNER.test(criterion) || DONE_BY_OWNER.test(criterion) || OWNER_DOES.test(criterion)) return "verlangt etwas, das nur Ugur tun kann";
  if (ON_DEVICE.test(criterion) && MEASURED.test(criterion)) return "verlangt eine Messung an einem Gerät, die das Team nicht machen kann";
  return null;
}

const OWNER_ONLY_HELP =
  "Das Team schließt jedes Ticket allein ab: Was nur Ugur prüfen kann, steht als „Bei der Abnahme durch Ugur:“ in der Beschreibung, was er liefern muss, fragst du vorher mit ask_owner, und eine Untersuchung belegt die Ursache mit dem, was das Team selbst prüfen kann (Code mit Dateipfad und Zeile, Tests, Logs); ein Gerät oder einen Browser hat es nicht.";

export function findCycle(tickets: { key: string; dependsOn?: string[] }[]): string[] | null {
  const edges = new Map(tickets.map((ticket) => [ticket.key, ticket.dependsOn ?? []]));
  const state = new Map<string, "open" | "done">();
  const path: string[] = [];
  const visit = (node: string): string[] | null => {
    if (state.get(node) === "done") return null;
    if (state.get(node) === "open") return [...path.slice(path.indexOf(node)), node];
    state.set(node, "open");
    path.push(node);
    for (const next of edges.get(node) ?? []) {
      const found = edges.has(next) ? visit(next) : null;
      if (found) return found;
    }
    path.pop();
    state.set(node, "done");
    return null;
  };
  for (const node of edges.keys()) {
    const found = visit(node);
    if (found) return found;
  }
  return null;
}

/** Which tickets of a sprint may run side by side: no dependency between them and no shared area (ADR 0058, B5). */
export function overlappingAreas(left: readonly string[], right: readonly string[]): boolean {
  const norm = (path: string) => path.replace(/^\.?\//, "").replace(/\/+$/, "").toLowerCase();
  return left.some((a) => right.some((b) => {
    const [x, y] = [norm(a), norm(b)];
    return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`) || !x || !y;
  }));
}
