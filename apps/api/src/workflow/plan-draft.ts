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
 * in no sprint or in two, a dependency in a later sprint. Empty when the plan can be filed.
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
  return problems;
}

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
