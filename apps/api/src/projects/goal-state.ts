import type { Env } from "../env.ts";

/** The approved goal of a project (ADR 0059, Z3): only the reference, the text lives in the repository's PRODUCT.md. */
export interface ProjectGoal {
  /** sha-256 of the approved PRODUCT.md. */
  sha: string;
  commit: string | null;
  prUrl: string | null;
  /** When the owner approved it (s). */
  at: number | null;
}

export async function projectGoal(env: Env, tenantId: string, projectId: string): Promise<ProjectGoal | null> {
  const row = await env.DB.prepare("SELECT goal_sha, goal_commit, goal_pr_url, goal_at FROM projects WHERE tenant_id = ? AND id = ?")
    .bind(tenantId, projectId)
    .first<{ goal_sha: string | null; goal_commit: string | null; goal_pr_url: string | null; goal_at: number | null }>();
  return row?.goal_sha ? { sha: row.goal_sha, commit: row.goal_commit, prUrl: row.goal_pr_url, at: row.goal_at } : null;
}

export async function projectName(env: Env, tenantId: string, projectId: string | null): Promise<string> {
  if (!projectId) return "Projekt";
  const row = await env.DB.prepare("SELECT name FROM projects WHERE tenant_id = ? AND id = ?").bind(tenantId, projectId).first<{ name: string }>();
  return row?.name ?? projectId;
}

/** One line for a planning prompt: the files hold the goal, the prompt only says that it exists and counts. */
export function goalLine(goal: ProjectGoal | null): string {
  if (!goal) return "";
  const pending = goal.prUrl ? ` Ist der Pull Request (${goal.prUrl}) noch nicht gemergt, lies die Datei auf seinem Branch.` : "";
  return `Ziel des Projekts: PRODUCT.md im Repository, von Ugur freigegeben.${pending} Lies sie vor dem Planen. Plane gegen Zweck, Erfolgskriterien, Nicht-Ziele und Leitplanken; nenne, zu welchem Meilenstein das Vorhaben gehört. Was ihr widerspricht, planst du nicht, sondern nennst es Ugur.`;
}
