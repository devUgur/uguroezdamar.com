import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import type { PlanDraft } from "../workflow/plan-draft.ts";
import { discardDraft } from "./plan.ts";
import { saveClaims } from "./claims.ts";
import { createTask } from "./tasks.ts";
import { servesRef } from "../projects/progress.ts";

export interface FiledPlan {
  epics: number;
  tickets: number;
  sprints: { name: string; tickets: number }[];
}

/**
 * Files a checked plan below its initiative (ADR 0058, B3): epics, tickets with dependencies and areas, sprints in the
 * order given. Every ticket goes through createTask, so classification and events stay the same as with task_create.
 * When anything fails, the part already filed is discarded: a plan is there whole or not at all.
 */
export async function filePlan(env: Env, caller: Caller, input: { projectId: string; initiativeId: string; plan: PlanDraft }): Promise<FiledPlan> {
  const ids = new Map<string, string>();
  try {
    for (const epic of input.plan.epics) {
      const created = await createTask(env, caller, { projectId: input.projectId, kind: "epic", parentId: input.initiativeId, title: epic.title, description: epic.goal, acceptanceCriteria: epic.goal });
      if ("error" in created) throw new Error(`Epic „${epic.title}“: ${created.error}`);
      ids.set(epic.key, created.task.id);
    }
    // Dependencies point backwards only after a topological order; the check already refused cycles.
    const tickets = input.plan.epics.flatMap((epic) => epic.tickets.map((ticket) => ({ ...ticket, epic: epic.key })));
    for (const ticket of order(tickets)) {
      const created = await createTask(env, caller, {
        projectId: input.projectId,
        kind: ticket.kind,
        parentId: ids.get(ticket.epic),
        title: ticket.title,
        // What of the goal it serves stays with the ticket, for the developer and the QA (PL4).
        description: [
          ticket.description,
          ticket.serves ? `Zahlt ein auf: ${ticket.serves}` : "",
          ticket.enabler ? "Befähiger: Arbeit am Repository, die Tickets des Ziels brauchen." : "",
          `Bereiche: ${ticket.areas.join(", ")}`,
        ].filter(Boolean).join("\n\n"),
        acceptanceCriteria: ticket.acceptanceCriteria.join("\n"),
        role: ticket.role ?? "developer",
        storyPoints: ticket.points,
        priority: ticket.priority,
        dependsOn: (ticket.dependsOn ?? []).map((dependency) => ids.get(dependency)).filter(Boolean),
      });
      if ("error" in created) throw new Error(`Ticket „${ticket.title}“: ${created.error}`);
      ids.set(ticket.key, created.task.id);
      await saveClaims(env.DB, caller.tenantId, created.task.id, ticket.claims);
      // Milestone and criterion order the sprint and count towards the goal (PL7).
      const ref = servesRef(ticket.serves);
      await env.DB.prepare("UPDATE tasks SET areas = ?, serves = ?, milestone = ?, criterion = ? WHERE tenant_id = ? AND id = ?")
        .bind(JSON.stringify(ticket.areas), ticket.serves ?? null, ref.milestone, ref.criterion, caller.tenantId, created.task.id).run();
    }
    // created_at orders the sprints (approvePlanning, finishSprint): one second apart, after any sprint of the project.
    const last = await env.DB.prepare("SELECT MAX(created_at) AS at FROM sprints WHERE tenant_id = ? AND project_id = ?").bind(caller.tenantId, input.projectId).first<{ at: number | null }>();
    let at = Math.max(Math.floor(Date.now() / 1000), Number(last?.at ?? 0) + 1);
    for (const sprint of input.plan.sprints) {
      const sprintId = crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare("INSERT INTO sprints (id, tenant_id, project_id, name, goal, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'planned', ?, ?, ?)")
          .bind(sprintId, caller.tenantId, input.projectId, sprint.name, sprint.goal, caller.actor, at, at),
        ...sprint.tickets.map((key) => env.DB.prepare("UPDATE tasks SET sprint_id = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND sprint_id IS NULL").bind(sprintId, caller.tenantId, ids.get(key) ?? "")),
      ]);
      at += 1;
    }
    return { epics: input.plan.epics.length, tickets: tickets.length, sprints: input.plan.sprints.map((sprint) => ({ name: sprint.name, tickets: sprint.tickets.length })) };
  } catch (error) {
    await discardDraft(env, caller.tenantId, input.initiativeId).catch((cleanup: unknown) => console.error("plan draft not discarded", cleanup instanceof Error ? cleanup.message : cleanup));
    throw error;
  }
}

/** Tickets so that each comes after what it depends on. */
function order<T extends { key: string; dependsOn?: string[] }>(tickets: T[]): T[] {
  const byKey = new Map(tickets.map((ticket) => [ticket.key, ticket]));
  const placed = new Set<string>();
  const result: T[] = [];
  const place = (ticket: T) => {
    if (placed.has(ticket.key)) return;
    placed.add(ticket.key);
    for (const dependency of ticket.dependsOn ?? []) {
      const before = byKey.get(dependency);
      if (before) place(before);
    }
    result.push(ticket);
  };
  tickets.forEach(place);
  return result;
}
