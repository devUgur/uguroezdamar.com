import { createTask, TASK_STATUSES } from "../work/tasks.ts";
import { createInitiative } from "../work/initiatives.ts";
import { revisePlanning, WorkflowError } from "../workflow/engine.ts";
import type { Tool } from "./port.ts";
import { str, ToolInputError } from "./port.ts";

/**
 * The board for agents (plan stage 4): reading the work of the conversation's scope and filing new backlog items.
 * Filing never assigns, starts or approves anything; that stays on the board with Ugur.
 */
const tasksList: Tool = {
  spec: {
    name: "tasks_list",
    description: "Aufgaben des Projekts (Firmenebene: aller Projekte) nach Status, mit Titel, Priorität und Bearbeiter.",
    parameters: {
      type: "object",
      properties: { status: { type: "string", enum: [...TASK_STATUSES], description: "leer = alle offenen" } },
    },
  },
  async run(args, context) {
    const status = typeof args.status === "string" && args.status ? args.status : null;
    if (status && !(TASK_STATUSES as readonly string[]).includes(status)) throw new ToolInputError("Unbekannter Status.");
    const { results } = await context.env.DB.prepare(
      `SELECT t.id, t.project_id AS projectId, t.title, t.status, t.priority, t.story_points AS storyPoints, t.agent_id AS agentId,
              (t.acceptance_criteria IS NOT NULL AND t.acceptance_criteria <> '') AS hasCriteria
         FROM tasks t
        WHERE t.tenant_id = ? AND (? = '' OR t.project_id = ?) AND (? IS NULL AND t.status <> 'done' OR t.status = ?)
        ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, t.updated_at DESC
        LIMIT 80`,
    )
      .bind(context.tenantId, context.projectId, context.projectId, status, status)
      .all<{ status: string }>();
    const byStatus = Object.fromEntries(TASK_STATUSES.map((name) => [name, results.filter((task) => task.status === name).length]));
    return { scope: context.projectId || "firma", byStatus, tasks: results };
  },
};

const taskCreate: Tool = {
  requiresProject: true,
  spec: {
    name: "task_create",
    description: "Legt ein Ticket im Backlog dieses Projekts an: Epic, Story oder Task, mit Abnahmekriterien, Rolle und Abhängigkeiten. Liefert die ID für parentId und dependsOn.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        kind: { type: "string", enum: ["epic", "story", "task"], description: "Standard task" },
        parentId: { type: "string", description: "Epic einer Story/Task; ein Epic hängt automatisch am Vorhaben" },
        description: { type: "string", description: "Ziel, Kontext, Umfang und Nicht-Umfang, betroffene Bereiche, Testanforderung" },
        acceptanceCriteria: { type: "string", description: "eine prüfbare Bedingung je Zeile" },
        role: { type: "string", description: "Agent-ID, z. B. developer" },
        dependsOn: { type: "array", items: { type: "string" }, description: "IDs der Tickets, die vorher fertig sein müssen" },
        priority: { type: "string", enum: ["low", "normal", "high", "urgent"] },
        storyPoints: { type: "number" },
        intelligence: {
          type: "object",
          description: "Optionaler manueller Override der geplanten Task-Klassifizierung: modelTier T0 bis T4 sowie reasoning, executionMode und reviewLevel.",
          properties: {
            modelTier: { type: "string", enum: ["T0", "T1", "T2", "T3", "T4"] },
            reasoning: { type: "string", enum: ["low", "medium", "high"] },
            executionMode: { type: "string", enum: ["local", "cloud", "hybrid"] },
            reviewLevel: { type: "string", enum: ["none", "standard", "independent"] },
          },
        },
      },
      required: ["title", "acceptanceCriteria"],
    },
  },
  async run(args, context) {
    // In a planning run the conversation's task is the initiative: epics hang below it by default.
    const initiative = context.taskId
      ? await context.env.DB.prepare("SELECT id FROM tasks WHERE tenant_id = ? AND id = ? AND kind = 'initiative'").bind(context.tenantId, context.taskId).first<{ id: string }>()
      : null;
    const parentId = typeof args.parentId === "string" && args.parentId ? args.parentId : args.kind === "epic" && initiative ? initiative.id : undefined;
    // A ticket out of a conversation with the developer of a machine is that machine's (ADR 0055). The seat comes from
    // the conversation, never from the model, and a project that works in the cloud only keeps its tickets there.
    const seat = context.threadId && !context.taskId && args.kind !== "epic"
      ? await context.env.DB.prepare(
          `SELECT h.seat_id FROM threads h JOIN projects p ON p.tenant_id = h.tenant_id AND p.id = ?
            WHERE h.tenant_id = ? AND h.id = ? AND h.seat_id IS NOT NULL AND COALESCE(p.placement, '') <> 'cloud-only'`,
        ).bind(context.projectId, context.tenantId, context.threadId).first<{ seat_id: string }>()
      : null;
    const created = await createTask(
      context.env,
      { actor: `agent:${context.agentId}`, tenantId: context.tenantId, scopes: [] },
      { ...args, title: str(args, "title"), projectId: context.projectId, parentId, seatId: seat?.seat_id ?? undefined },
    );
    if ("error" in created) throw new ToolInputError(created.error);
    return { id: created.task.id, kind: created.task.kind, parentId: created.task.parentId, status: created.task.status, title: created.task.title, projectId: created.task.projectId, ...(created.task.seatId ? { seatId: created.task.seatId } : {}) };
  },
};

const taskRefine: Tool = {
  requiresProject: true,
  spec: {
    name: "task_refine",
    description: "Schärft die Aufgabe dieses Laufs: Ziel und Kontext, überprüfbare Abnahmekriterien (eine je Zeile).",
    parameters: {
      type: "object",
      properties: { description: { type: "string" }, acceptanceCriteria: { type: "string" } },
      required: ["acceptanceCriteria"],
    },
  },
  async run(args, context) {
    if (!context.taskId) throw new ToolInputError("Dieser Lauf gehört zu keiner Aufgabe.");
    const criteria = str(args, "acceptanceCriteria").trim();
    const description = typeof args.description === "string" ? args.description.trim() : "";
    if (criteria.length < 10 || criteria.length > 5_000) throw new ToolInputError("Abnahmekriterien: 10 bis 5.000 Zeichen.");
    const updated = await context.env.DB.prepare(
      `UPDATE tasks SET acceptance_criteria = ?, description = COALESCE(NULLIF(?, ''), description), updated_at = unixepoch()
        WHERE tenant_id = ? AND id = ? AND project_id = ? AND status <> 'done'`,
    )
      .bind(criteria, description.slice(0, 10_000), context.tenantId, context.taskId, context.projectId)
      .run();
    if (!updated.meta.changes) throw new ToolInputError("Aufgabe nicht gefunden oder schon erledigt.");
    return { taskId: context.taskId, acceptanceCriteria: criteria.split("\n").filter(Boolean).length };
  },
};

const askOwner: Tool = {
  requiresProject: true,
  spec: {
    name: "ask_owner",
    description: "Rückfragen an Ugur zum Vorhaben; der Ablauf wartet auf seine Antworten.",
    parameters: {
      type: "object",
      properties: {
        questions: {
          type: "array",
          items: {
            type: "object",
            properties: { question: { type: "string" }, why: { type: "string" }, proposal: { type: "string" } },
            required: ["question"],
          },
        },
      },
      required: ["questions"],
    },
  },
  async run(args, context) {
    if (!context.taskId) throw new ToolInputError("Rückfragen gehören zu einem Vorhaben.");
    const questions = (Array.isArray(args.questions) ? args.questions : []).slice(0, 5) as { question?: unknown; why?: unknown; proposal?: unknown }[];
    const valid = questions.filter((entry) => typeof entry.question === "string" && entry.question.trim());
    if (!valid.length) throw new ToolInputError("Mindestens eine Frage.");
    await context.env.DB.batch(
      valid.map((entry) =>
        context.env.DB.prepare("INSERT INTO owner_questions (id, tenant_id, initiative_id, question, why, proposal, asked_by) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(
          crypto.randomUUID(), context.tenantId, context.taskId, String(entry.question).trim().slice(0, 1_000),
          typeof entry.why === "string" ? entry.why.slice(0, 1_000) : null, typeof entry.proposal === "string" ? entry.proposal.slice(0, 1_000) : null, context.agentId,
        ),
      ),
    );
    return { asked: valid.length, note: "Ugur beantwortet sie im Office. Schließe deinen Schritt ab, soweit es ohne die Antworten geht." };
  },
};

/** A sprint this large delivers nothing Ugur can check in one go. */
const SPRINT_TICKETS = 20;

/** The goal of a sprint: one sentence that says what can be checked afterwards. */
function sprintGoal(value: string): string {
  const goal = value.trim();
  if (goal.length < 10 || goal.length > 200 || /[\r\n]/.test(goal)) {
    throw new ToolInputError("Das Sprintziel ist ein Satz (10 bis 200 Zeichen, ohne Zeilenumbruch): was Ugur nach dem Sprint prüfen kann.");
  }
  return goal;
}

const sprintPropose: Tool = {
  requiresProject: true,
  spec: {
    name: "sprint_propose",
    description:
      "Schlägt einen Sprint vor: Name, Ziel in einem Satz (was danach prüfbar da ist) und seine Tickets. Sprints laufen in der Reihenfolge, in der du sie vorschlägst. Nur Tickets eines Vorhabens, die in keinem Sprint liegen; eine Abhängigkeit liegt im selben oder einem früheren Sprint. Ugur gibt die Sprints mit der Planung frei.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string" },
        goal: { type: "string", description: "ein Satz: was Ugur nach dem Sprint prüfen kann" },
        taskIds: { type: "array", items: { type: "string" }, description: "Stories und Tasks dieses Sprints" },
      },
      required: ["name", "goal", "taskIds"],
    },
  },
  async run(args, context) {
    const name = str(args, "name").trim().slice(0, 120);
    const goal = sprintGoal(str(args, "goal"));
    const ids = [...new Set((Array.isArray(args.taskIds) ? args.taskIds : []).filter((value): value is string => typeof value === "string" && /^[0-9a-f-]{36}$/.test(value)))];
    if (!ids.length) throw new ToolInputError("Mindestens ein Ticket.");
    if (ids.length > SPRINT_TICKETS) throw new ToolInputError(`Höchstens ${SPRINT_TICKETS} Tickets je Sprint; schneide ihn kleiner.`);
    const marks = ids.map(() => "?").join(", ");
    const [{ results }, own] = await Promise.all([
      context.env.DB.prepare(
        `SELECT t.id, t.title, t.kind, t.status, t.sprint_id, t.acceptance_criteria,
                CASE p.kind WHEN 'initiative' THEN p.id WHEN 'epic' THEN p.parent_id END AS initiative_id
           FROM tasks t LEFT JOIN tasks p ON p.tenant_id = t.tenant_id AND p.id = t.parent_id
          WHERE t.tenant_id = ? AND t.project_id = ? AND t.id IN (${marks})`,
      ).bind(context.tenantId, context.projectId, ...ids).all<{ id: string; title: string; kind: string; status: string; sprint_id: string | null; acceptance_criteria: string | null; initiative_id: string | null }>(),
      // In a planning run the conversation's task is the initiative the sprint belongs to.
      context.taskId
        ? context.env.DB.prepare("SELECT id FROM tasks WHERE tenant_id = ? AND id = ? AND kind = 'initiative'").bind(context.tenantId, context.taskId).first<{ id: string }>()
        : null,
    ]);
    const titles = (rows: { title: string }[]) => rows.map((row) => `„${row.title}“`).join(", ");
    // In the order the planner named them.
    const found = results.filter((row) => (row.kind === "story" || row.kind === "task") && row.status === "backlog").sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    const missing = ids.filter((id) => !found.some((row) => row.id === id));
    if (missing.length) throw new ToolInputError(`Nicht im Backlog dieses Projekts (oder Epic): ${missing.join(", ")}`);
    const foreign = own ? found.filter((row) => row.initiative_id !== own.id) : found.filter((row) => row.initiative_id !== found[0]?.initiative_id);
    if (foreign.length) throw new ToolInputError(own ? `Gehört nicht zu diesem Vorhaben: ${titles(foreign)}` : `Ein Sprint enthält nur Tickets eines Vorhabens. Aus einem anderen: ${titles(foreign)}`);
    const taken = found.filter((row) => row.sprint_id);
    if (taken.length) throw new ToolInputError(`Liegt schon in einem Sprint: ${titles(taken)}`);
    const vague = found.filter((row) => !row.acceptance_criteria?.trim());
    if (vague.length) throw new ToolInputError(`Ohne Abnahmekriterien nicht sprintbereit: ${titles(vague)}`);
    // Sprints run in the order they are proposed: what a ticket waits for is done, in this sprint or in one that exists.
    const { results: dependencies } = await context.env.DB.prepare(
      `SELECT d.task_id, b.id, b.title, b.status, b.sprint_id FROM task_dependencies d
         JOIN tasks b ON b.tenant_id = d.tenant_id AND b.id = d.depends_on
        WHERE d.tenant_id = ? AND d.task_id IN (${marks})`,
    ).bind(context.tenantId, ...ids).all<{ task_id: string; id: string; title: string; status: string; sprint_id: string | null }>();
    const late = dependencies.filter((entry) => !ids.includes(entry.id) && entry.status !== "done" && !entry.sprint_id);
    if (late.length) {
      const pairs = late.map((entry) => `„${found.find((row) => row.id === entry.task_id)?.title ?? entry.task_id}“ braucht „${entry.title}“`).join("; ");
      throw new ToolInputError(`Eine Abhängigkeit läge in einem späteren Sprint: ${pairs}. Nimm das benötigte Ticket in diesen oder einen früheren Sprint.`);
    }
    // created_at is the order of the sprints (approvePlanning, finishSprint): two proposals within one second must not tie.
    const last = await context.env.DB.prepare("SELECT MAX(created_at) AS at FROM sprints WHERE tenant_id = ? AND project_id = ?").bind(context.tenantId, context.projectId).first<{ at: number | null }>();
    const createdAt = Math.max(Math.floor(Date.now() / 1000), Number(last?.at ?? 0) + 1);
    const sprintId = crypto.randomUUID();
    await context.env.DB.batch([
      context.env.DB.prepare("INSERT INTO sprints (id, tenant_id, project_id, name, goal, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'planned', ?, ?, ?)")
        .bind(sprintId, context.tenantId, context.projectId, name, goal, `agent:${context.agentId}`, createdAt, createdAt),
      ...ids.map((id) => context.env.DB.prepare("UPDATE tasks SET sprint_id = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND sprint_id IS NULL").bind(sprintId, context.tenantId, id)),
    ]);
    const within = new Set(dependencies.filter((entry) => ids.includes(entry.id)).map((entry) => entry.task_id));
    return {
      sprintId, goal, tickets: ids.length, status: "planned",
      startsTogether: found.filter((row) => !within.has(row.id)).map((row) => row.title),
      note: "Aktiv wird er, wenn Ugur die Planung freigibt; nach ihm der nächste, den du vorschlägst.",
    };
  },
};

const initiativeStart: Tool = {
  requiresProject: true,
  spec: {
    name: "initiative_start",
    description: "Startet die Teamplanung eines Vorhabens bis Backlog und Sprint.",
    parameters: {
      type: "object",
      properties: { title: { type: "string" }, brief: { type: "string" } },
      required: ["title", "brief"],
    },
  },
  async run(args, context) {
    const result = await createInitiative(context.env, { actor: `agent:${context.agentId}`, tenantId: context.tenantId, scopes: [] }, {
      projectId: context.projectId,
      title: str(args, "title"),
      brief: str(args, "brief"),
    });
    if ("error" in result) throw new ToolInputError(result.error);
    return { initiativeId: result.initiativeId, note: "Das Team plant jetzt; Ugur sieht den Stand im Office unter Vorhaben." };
  },
};

/** Offered only in the conversation about an initiative's plan (runtime/thread-runtime.ts), never in a planning step. */
export const PLAN_REVISE = "plan_revise";
/**
 * Not for the conversation about a plan: what writes the draft, because only the planning step does that, and
 * ask_owner, because Ugur is in the conversation and an open question would hold up the next planning step.
 */
const STEP_ONLY_TOOLS = ["task_create", "task_refine", "sprint_propose", "ask_owner"];

/** The tools of the planner in a conversation about a plan: everything that reads, and the way back into the planning. */
export function planConversationTools(tools: readonly string[]): string[] {
  return [...tools.filter((name) => !STEP_ONLY_TOOLS.includes(name)), PLAN_REVISE];
}

const planRevise: Tool = {
  requiresProject: true,
  spec: {
    name: PLAN_REVISE,
    description:
      "Schickt den Plan dieses Vorhabens mit Ugurs Änderungswünschen zurück in die Planung: Der Planungsschritt läuft neu und ersetzt den bisherigen Entwurf. Nur wenn Ugur die Änderung in diesem Gespräch verlangt hat und der Plan auf seine Freigabe wartet.",
    parameters: {
      type: "object",
      properties: { changes: { type: "string", description: "Was sich am Plan ändern soll, in Ugurs Sinn und vollständig: der Planer liest nur das" } },
      required: ["changes"],
    },
  },
  async run(args, context) {
    if (!context.taskId) throw new ToolInputError("Dieses Gespräch gehört zu keinem Vorhaben.");
    try {
      const revised = await revisePlanning(context.env, { actor: `agent:${context.agentId}`, tenantId: context.tenantId, scopes: [] }, context.taskId, str(args, "changes"));
      return { round: revised.round, note: "Der Planungsschritt läuft neu. Ugur sieht den überarbeiteten Plan beim Vorhaben im Office und gibt ihn dort frei." };
    } catch (error) {
      // Not waiting for his approval, or too short: the planner tells Ugur why nothing changed.
      if (error instanceof WorkflowError) throw new ToolInputError(error.message);
      throw error;
    }
  },
};

export const workTools: Tool[] = [tasksList, taskCreate, taskRefine, askOwner, sprintPropose, initiativeStart, planRevise];
