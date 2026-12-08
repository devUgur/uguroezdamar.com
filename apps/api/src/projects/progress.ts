import type { Env } from "../env.ts";
import { GOAL_STEP, goalHash, goalIn } from "../workflow/onboarding.ts";

/**
 * Progress against the goal (PL7, D5): the milestones and acceptance criteria of the approved PRODUCT.md, and which
 * tickets pay into them. A criterion is met when at least one ticket serves it and every ticket that serves it is done,
 * which means merged. Criteria carry an id by their place (M1.1, M1.2 …) where the file gives none; the planner gets
 * the same ids, so its tickets name them in `serves`.
 */
export interface Criterion {
  id: string;
  text: string;
  tickets: number;
  done: number;
  met: boolean;
}

export interface Milestone {
  id: string;
  number: number;
  title: string;
  criteria: Criterion[];
  met: number;
}

export interface GoalProgress {
  projectId: string;
  milestones: Milestone[];
  /** The first milestone with an open criterion: what the work is on now. */
  current: string | null;
  /** Tickets that name a milestone but no criterion of it, and those that name none. */
  unassigned: number;
}

/** Milestone and criterion a ticket's serves names, e.g. "M1.2 Upload" → 1 and "M1.2"; "M2: …" → 2 and null. */
export function servesRef(text: string | null | undefined): { milestone: number | null; criterion: string | null } {
  const found = /(?<![\p{L}\p{N}])M(\d{1,2})(?:\.(\d{1,2}))?(?![\p{L}\p{N}])/u.exec(text ?? "");
  if (!found) return { milestone: null, criterion: null };
  const milestone = Number(found[1]);
  return { milestone, criterion: found[2] ? `M${milestone}.${Number(found[2])}` : null };
}

/** The milestones of a PRODUCT.md with their criteria, in order. Accepts sub-bullets under "Abnahmekriterien:" or a list after the colon. */
export function parseMilestones(product: string): { id: string; number: number; title: string; criteria: { id: string; text: string }[] }[] {
  const section = product.replace(/\r\n/g, "\n").split(/^## +Meilensteine\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const blocks = section.split(/^### +/m).slice(1);
  return blocks.map((block, index) => {
    const [heading = "", ...lines] = block.split("\n");
    const named = /^M(\d{1,2})\s*[:.–-]\s*(.*)$/.exec(heading.trim());
    const number = named ? Number(named[1]) : index + 1;
    const title = (named ? (named[2] ?? "") : heading).trim();
    const criteria: string[] = [];
    let inside = false;
    for (const line of lines) {
      const top = /^- +([^:]+):\s*(.*)$/.exec(line);
      if (top) {
        inside = /abnahmekriterien/i.test(top[1] ?? "");
        if (inside && top[2]?.trim() && top[2].trim() !== "…") criteria.push(...top[2].split(/;\s+/).map((entry) => entry.trim()).filter(Boolean));
        continue;
      }
      const sub = /^\s{2,}[-*] +(.+)$/.exec(line);
      if (inside && sub) criteria.push((sub[1] ?? "").trim());
      else if (line.trim() && !/^\s/.test(line)) inside = false;
    }
    return {
      id: `M${number}`,
      number,
      title,
      criteria: criteria.map((text, at) => {
        const own = /^(M\d{1,2}\.\d{1,2})\s*[:.–-]?\s*(.*)$/.exec(text);
        return own ? { id: own[1] ?? "", text: (own[2] ?? "").trim() || text } : { id: `M${number}.${at + 1}`, text };
      }),
    };
  });
}

/** The approved PRODUCT.md: the newest draft whose text has the approved fingerprint. */
export async function approvedProduct(env: Env, tenantId: string, projectId: string): Promise<string | null> {
  const project = await env.DB.prepare("SELECT goal_sha FROM projects WHERE tenant_id = ? AND id = ?").bind(tenantId, projectId).first<{ goal_sha: string | null }>();
  if (!project?.goal_sha) return null;
  const { results } = await env.DB.prepare(
    `SELECT a.content FROM planning_artifacts a JOIN tasks t ON t.tenant_id = a.tenant_id AND t.id = a.initiative_id
      WHERE a.tenant_id = ? AND t.project_id = ? AND a.kind = ? ORDER BY a.created_at DESC, a.version DESC LIMIT 12`,
  ).bind(tenantId, projectId, GOAL_STEP).all<{ content: string }>();
  for (const row of results) {
    const product = goalIn(row.content).product;
    if (product && (await goalHash(product)) === project.goal_sha) return product;
  }
  return null;
}

export async function goalProgress(env: Env, tenantId: string, projectId: string): Promise<GoalProgress | null> {
  const product = await approvedProduct(env, tenantId, projectId);
  if (!product) return null;
  const { results } = await env.DB.prepare(
    "SELECT status, milestone, criterion, serves, description FROM tasks WHERE tenant_id = ? AND project_id = ? AND kind IN ('task', 'story') AND status <> 'cancelled'",
  ).bind(tenantId, projectId).all<{ status: string; milestone: number | null; criterion: string | null; serves: string | null; description: string | null }>();
  // Tickets filed before PL7 carry serves only in their description.
  const tickets = results.map((row) => {
    if (row.milestone !== null) return { done: row.status === "done", criterion: row.criterion };
    const ref = servesRef(row.serves ?? /^Zahlt ein auf: (.+)$/m.exec(row.description ?? "")?.[1] ?? null);
    return { done: row.status === "done", criterion: ref.criterion };
  });
  let unassigned = 0;
  const known = new Set<string>();
  const milestones = parseMilestones(product).map((milestone): Milestone => {
    const criteria = milestone.criteria.map((criterion): Criterion => {
      known.add(criterion.id);
      const serving = tickets.filter((ticket) => ticket.criterion === criterion.id);
      const done = serving.filter((ticket) => ticket.done).length;
      return { ...criterion, tickets: serving.length, done, met: serving.length > 0 && done === serving.length };
    });
    return { ...milestone, criteria, met: criteria.filter((criterion) => criterion.met).length };
  });
  for (const ticket of tickets) if (!ticket.criterion || !known.has(ticket.criterion)) unassigned += 1;
  const current = milestones.find((milestone) => milestone.met < milestone.criteria.length)?.id ?? null;
  return { projectId, milestones, current, unassigned };
}

/** "M1 Titel: 3 von 5 Kriterien" for each milestone up to the current one. */
export function progressLines(progress: GoalProgress): string[] {
  const upTo = progress.milestones.findIndex((milestone) => milestone.id === progress.current);
  const shown = upTo < 0 ? progress.milestones : progress.milestones.slice(0, upTo + 1);
  return shown.map((milestone) => `${milestone.id} ${milestone.title}: ${milestone.met} von ${milestone.criteria.length} Kriterien`);
}

/** For the planner: the current milestone's criteria with their ids, the open ones marked, so tickets can name them. */
export function criteriaForPlanning(progress: GoalProgress): string {
  const milestone = progress.milestones.find((entry) => entry.id === progress.current);
  if (!milestone) return "";
  return [
    `Stand des Ziels: ${progressLines(progress).join("; ")}.`,
    `Kriterien von ${milestone.id} (in serves mit Kennung nennen):`,
    ...milestone.criteria.map((criterion) => `- ${criterion.id}${criterion.met ? " (erfüllt)" : criterion.tickets ? ` (${criterion.done} von ${criterion.tickets} Tickets fertig)` : " (offen)"}: ${criterion.text}`),
  ].join("\n");
}
