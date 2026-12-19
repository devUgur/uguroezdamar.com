import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { findCycle } from "../workflow/plan-draft.ts";
import type { PatchOp, PlanPatch } from "../workflow/review.ts";
import { type PlanTicket, type PlanView, planOf } from "./plan.ts";
import { saveClaims } from "./claims.ts";
import { createTask } from "./tasks.ts";
import { transitionStatements } from "./transition.ts";

/**
 * A change to an approved plan (ADR 0059, Z4): after a sprint the review does not plan anew but sends operations against
 * the plan that is there. Existing epics, sprints and tickets are named by the first eight characters of their ID, new
 * ones by a key of the patch. What has begun is never touched: only tickets in the backlog or ready move or drop, and
 * only planned sprints take tickets. The result is checked like a whole plan (order of dependencies, cycles, size).
 */
/** How a patch names what exists: the first eight characters of the ID. */
export const refOf = (id: string) => id.slice(0, 8);
const MOVABLE = new Set(["backlog", "ready"]);
const SPRINT_TICKETS = 20;

/** The plan of an initiative as a patch sees it: what exists, by reference. */
interface Resolved {
  epics: Map<string, string>;
  sprints: Map<string, { id: string; status: string; index: number }>;
  tickets: Map<string, PlanTicket & { sprintId: string | null }>;
}

function resolve(plan: PlanView): Resolved {
  const tickets = new Map<string, PlanTicket & { sprintId: string | null }>();
  plan.sprints.forEach((sprint) => sprint.tickets.forEach((ticket) => tickets.set(refOf(ticket.id), { ...ticket, sprintId: sprint.id })));
  plan.unplanned.forEach((ticket) => tickets.set(refOf(ticket.id), { ...ticket, sprintId: null }));
  return {
    epics: new Map(plan.epics.map((epic) => [refOf(epic.id), epic.id])),
    sprints: new Map(plan.sprints.map((sprint, index) => [refOf(sprint.id), { id: sprint.id, status: sprint.status, index }])),
    tickets,
  };
}

/** What is wrong with a patch against this plan, in the words the planner reads. Empty when it can be applied. */
export function patchProblems(patch: PlanPatch, plan: PlanView): string[] {
  const problems: string[] = [];
  const known = resolve(plan);
  const newEpics = new Set(patch.ops.filter((op) => op.op === "epic").map((op) => op.key));
  const newSprints = patch.ops.filter((op) => op.op === "sprint").map((op) => op.key);
  const adds = patch.ops.filter((op): op is Extract<PatchOp, { op: "add" }> => op.op === "add");
  const keys = [...newEpics, ...newSprints, ...adds.map((op) => op.key)];
  const doubled = keys.filter((value, index) => keys.indexOf(value) !== index || known.epics.has(value) || known.sprints.has(value) || known.tickets.has(value));
  if (doubled.length) problems.push(`Schlüssel doppelt oder wie ein bestehender Verweis: ${[...new Set(doubled)].join(", ")}`);

  // Where every ticket ends up: index of its sprint (new sprints after all existing ones), or null when it runs nowhere.
  const sprintIndex = (target: string): number | null => {
    const existing = known.sprints.get(target);
    if (existing) return existing.status === "planned" ? existing.index : null;
    const position = newSprints.indexOf(target);
    return position >= 0 ? plan.sprints.length + position : null;
  };
  const placed = new Map<string, number | "done" | null>();
  for (const [key, ticket] of known.tickets) placed.set(key, ticket.status === "done" ? "done" : ticket.sprintId ? (known.sprints.get(refOf(ticket.sprintId))?.index ?? null) : null);
  const dropped = new Set<string>();
  const touched = new Set<string>();
  for (const op of patch.ops) {
    if (op.op !== "move" && op.op !== "drop") continue;
    const ticket = known.tickets.get(op.ticket);
    if (!ticket) {
      problems.push(`${op.op}: unbekanntes Ticket ${op.ticket}.`);
      continue;
    }
    if (!MOVABLE.has(ticket.status)) problems.push(`${op.op}: „${ticket.title}“ ist schon begonnen (${ticket.status}) und bleibt, wie es ist.`);
    if (touched.has(op.ticket)) problems.push(`${op.ticket} wird zweimal geändert.`);
    touched.add(op.ticket);
    if (op.op === "drop") {
      dropped.add(op.ticket);
      placed.set(op.ticket, null);
    } else {
      const index = sprintIndex(op.sprint);
      if (index === null) problems.push(`move: Sprint ${op.sprint} ist unbekannt oder schon begonnen; Tickets kommen nur in geplante Sprints.`);
      placed.set(op.ticket, index);
    }
  }
  for (const op of adds) {
    if (!known.epics.has(op.epic) && !newEpics.has(op.epic)) problems.push(`add ${op.key}: unbekanntes Epic ${op.epic}.`);
    const index = sprintIndex(op.sprint);
    if (index === null) problems.push(`add ${op.key}: Sprint ${op.sprint} ist unbekannt oder schon begonnen; neue Tickets kommen nur in geplante Sprints.`);
    placed.set(op.key, index);
  }
  for (const sprint of newSprints) {
    const index = plan.sprints.length + newSprints.indexOf(sprint);
    if (![...placed.values()].includes(index)) problems.push(`Der neue Sprint ${sprint} bleibt leer.`);
  }

  // Dependencies: of the new tickets and of every open ticket that stays in a sprint.
  const dependsOf = new Map<string, string[]>();
  for (const [key, ticket] of known.tickets) dependsOf.set(key, ticket.dependsOn.map((entry) => refOf(entry.id)));
  for (const op of adds) {
    const unknown = (op.dependsOn ?? []).filter((dependency) => !placed.has(dependency));
    if (unknown.length) problems.push(`add ${op.key} hängt von unbekannten Tickets ab: ${unknown.join(", ")}`);
    dependsOf.set(op.key, op.dependsOn ?? []);
  }
  for (const [key, dependencies] of dependsOf) {
    const own = placed.get(key);
    if (own === "done" || own === null || own === undefined) continue;
    for (const dependency of dependencies) {
      if (!placed.has(dependency)) continue; // outside the initiative: the board knows it, the patch does not move it
      const theirs = placed.get(dependency);
      if (dropped.has(dependency)) problems.push(`${key} braucht ${dependency}, das gestrichen wird.`);
      else if (theirs === null) problems.push(`${key} braucht ${dependency}, das in keinem Sprint liegt.`);
      else if (theirs !== "done" && theirs !== undefined && theirs > own) problems.push(`${key} braucht ${dependency}, das erst in einem späteren Sprint liegt.`);
    }
  }
  const cycle = findCycle([...dependsOf].map(([key, dependsOn]) => ({ key, dependsOn })));
  if (cycle) problems.push(`Abhängigkeiten im Kreis: ${cycle.join(" → ")}`);
  const sizes = new Map<number, number>();
  for (const index of placed.values()) if (typeof index === "number") sizes.set(index, (sizes.get(index) ?? 0) + 1);
  for (const [index, size] of sizes) if (size > SPRINT_TICKETS) problems.push(`Ein Sprint hätte ${size} Tickets; höchstens ${SPRINT_TICKETS}.`);
  return [...new Set(problems)];
}

/** One line per operation, in the owner's words, with the titles of what exists. */
export function patchLines(patch: PlanPatch, plan: PlanView): string[] {
  const known = resolve(plan);
  const sprintName = (target: string) => {
    const existing = known.sprints.get(target);
    if (existing) return `„${plan.sprints[existing.index]?.name ?? target}“`;
    const created = patch.ops.find((op) => op.op === "sprint" && op.key === target);
    return created && created.op === "sprint" ? `neuer Sprint „${created.name}“` : target;
  };
  const title = (target: string) => (known.tickets.get(target)?.title ? `„${known.tickets.get(target)?.title}“` : target);
  return patch.ops.map((op) => {
    if (op.op === "epic") return `Neues Epic „${op.title}“: ${op.goal}`;
    if (op.op === "sprint") return `Neuer Sprint „${op.name}“: ${op.goal}`;
    if (op.op === "add") return `Neues Ticket „${op.title}“ (${op.points} Punkte) in ${sprintName(op.sprint)}`;
    if (op.op === "move") return `${title(op.ticket)} nach ${sprintName(op.sprint)}`;
    return `${title(op.ticket)} streichen: ${op.reason}`;
  });
}

/** The plan as the review reads it: references, state and, for open tickets, their criteria; short on purpose. */
export function planText(plan: PlanView): string {
  const ticket = (entry: PlanTicket) => {
    const head = `  - [${refOf(entry.id)}] ${entry.title} · ${entry.status}${entry.storyPoints ? ` · ${entry.storyPoints} P.` : ""}${entry.dependsOn.length ? ` · braucht ${entry.dependsOn.map((dependency) => refOf(dependency.id)).join(", ")}` : ""}`;
    return entry.status === "done" ? head : [head, ...entry.acceptanceCriteria.slice(0, 4).map((criterion) => `      · ${criterion.slice(0, 160)}`)].join("\n");
  };
  return [
    `Epics: ${plan.epics.map((epic) => `[${refOf(epic.id)}] ${epic.title}`).join("; ") || "keine"}`,
    ...plan.sprints.map((sprint) => [`[${refOf(sprint.id)}] ${sprint.name} (${sprint.status}): ${sprint.goal ?? ""}`, ...sprint.tickets.map(ticket)].join("\n")),
    plan.unplanned.length ? ["Ohne Sprint:", ...plan.unplanned.map(ticket)].join("\n") : "",
  ].filter(Boolean).join("\n\n").slice(0, 16_000);
}

export interface AppliedPatch {
  added: number;
  moved: number;
  dropped: number;
  sprints: number;
}

/**
 * Applies a checked patch: new epics, sprints and tickets first (through createTask, so classification and events stay
 * the same), then moves and drops in one batch. A dropped ticket leaves the plan for the backlog, where the owner may
 * delete it; nothing is deleted here. When creating fails, what this call created is removed again.
 */
export async function applyPatch(env: Env, caller: Caller, input: { projectId: string; initiativeId: string; patch: PlanPatch }): Promise<AppliedPatch> {
  const plan = await planOf(env, caller.tenantId, input.initiativeId);
  const problems = patchProblems(input.patch, plan);
  if (problems.length) throw new Error(`Der Patch passt nicht mehr zum Plan: ${problems.slice(0, 4).join(" ")}`);
  const known = resolve(plan);
  const ids = new Map<string, string>();
  const created: string[] = [];
  const sprintsCreated: string[] = [];
  const idOf = (target: string) => ids.get(target) ?? known.sprints.get(target)?.id ?? known.epics.get(target) ?? known.tickets.get(target)?.id ?? "";
  try {
    for (const op of input.patch.ops) {
      if (op.op !== "epic") continue;
      const epic = await createTask(env, caller, { projectId: input.projectId, kind: "epic", parentId: input.initiativeId, title: op.title, description: op.goal, acceptanceCriteria: op.goal });
      if ("error" in epic) throw new Error(`Epic „${op.title}“: ${epic.error}`);
      ids.set(op.key, epic.task.id);
      created.push(epic.task.id);
    }
    const last = await env.DB.prepare("SELECT MAX(created_at) AS at FROM sprints WHERE tenant_id = ? AND project_id = ?").bind(caller.tenantId, input.projectId).first<{ at: number | null }>();
    let at = Math.max(Math.floor(Date.now() / 1000), Number(last?.at ?? 0) + 1);
    for (const op of input.patch.ops) {
      if (op.op !== "sprint") continue;
      const id = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO sprints (id, tenant_id, project_id, name, goal, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'planned', ?, ?, ?)")
        .bind(id, caller.tenantId, input.projectId, op.name, op.goal, caller.actor, at, at).run();
      ids.set(op.key, id);
      sprintsCreated.push(id);
      at += 1;
    }
    const adds = input.patch.ops.filter((op): op is Extract<PatchOp, { op: "add" }> => op.op === "add");
    for (const op of ordered(adds)) {
      const ticket = await createTask(env, caller, {
        projectId: input.projectId,
        kind: op.kind,
        parentId: idOf(op.epic),
        title: op.title,
        description: `${op.description}\n\nBereiche: ${op.areas.join(", ")}`,
        acceptanceCriteria: op.acceptanceCriteria.join("\n"),
        role: op.role ?? "developer",
        storyPoints: op.points,
        priority: op.priority,
        dependsOn: (op.dependsOn ?? []).map(idOf).filter(Boolean),
      });
      if ("error" in ticket) throw new Error(`Ticket „${op.title}“: ${ticket.error}`);
      ids.set(op.key, ticket.task.id);
      created.push(ticket.task.id);
      await saveClaims(env.DB, caller.tenantId, ticket.task.id, op.claims);
      await env.DB.prepare("UPDATE tasks SET areas = ?, sprint_id = ? WHERE tenant_id = ? AND id = ?").bind(JSON.stringify(op.areas), idOf(op.sprint), caller.tenantId, ticket.task.id).run();
    }
  } catch (error) {
    await env.DB.batch([
      ...created.flatMap((id) => [
        env.DB.prepare("DELETE FROM task_dependencies WHERE tenant_id = ? AND (task_id = ? OR depends_on = ?)").bind(caller.tenantId, id, id),
        env.DB.prepare("DELETE FROM task_claims WHERE tenant_id = ? AND task_id = ?").bind(caller.tenantId, id),
        env.DB.prepare("DELETE FROM tasks WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, id),
      ]),
      ...sprintsCreated.map((id) => env.DB.prepare("DELETE FROM sprints WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, id)),
    ]).catch((cleanup: unknown) => console.error("patch not undone", cleanup instanceof Error ? cleanup.message : cleanup));
    throw error;
  }
  const changes = input.patch.ops.flatMap((op) => {
    if (op.op === "move") return [env.DB.prepare("UPDATE tasks SET sprint_id = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status IN ('backlog', 'ready')").bind(idOf(op.sprint), caller.tenantId, idOf(op.ticket))];
    if (op.op === "drop") {
      return [
        env.DB.prepare("UPDATE tasks SET sprint_id = NULL, updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status IN ('backlog', 'ready')").bind(caller.tenantId, idOf(op.ticket)),
        ...transitionStatements(env, { tenantId: caller.tenantId, taskId: idOf(op.ticket), from: ["ready"], to: "backlog", source: "workflow", actor: caller.actor, reason: "aus dem Plan genommen" }),
      ];
    }
    return [];
  });
  if (changes.length) await env.DB.batch(changes);
  const count = (kind: PatchOp["op"]) => input.patch.ops.filter((op) => op.op === kind).length;
  return { added: count("add"), moved: count("move"), dropped: count("drop"), sprints: count("sprint") };
}

/** New tickets so that each comes after the new tickets it depends on. */
function ordered<T extends { key: string; dependsOn?: string[] }>(tickets: T[]): T[] {
  const byKey = new Map(tickets.map((ticket) => [ticket.key, ticket]));
  const done = new Set<string>();
  const result: T[] = [];
  const place = (ticket: T) => {
    if (done.has(ticket.key)) return;
    done.add(ticket.key);
    for (const dependency of ticket.dependsOn ?? []) {
      const before = byKey.get(dependency);
      if (before) place(before);
    }
    result.push(ticket);
  };
  tickets.forEach(place);
  return result;
}
