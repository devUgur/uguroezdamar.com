import type { Env } from "../env.ts";

/**
 * The skills a ticket works without (efficiency plan E16): a round of the regression collection may leave built-in
 * skills out, to measure what they are worth. An ordinary ticket never has any. A failed lookup leaves nothing out:
 * the run then works to all its rules, and the round's result is the worse measurement, not the work.
 */
export async function withheldSkills(env: Env, tenantId: string, taskId: string | null | undefined): Promise<string[]> {
  if (!taskId) return [];
  try {
    const row = await env.DB.prepare(
      "SELECT r.without_skills FROM tasks t JOIN eval_rounds r ON r.tenant_id = t.tenant_id AND r.id = t.eval_round_id WHERE t.tenant_id = ? AND t.id = ?",
    ).bind(tenantId, taskId).first<{ without_skills: string | null }>();
    return parseSkillList(row?.without_skills);
  } catch (error) {
    console.error("skills: Runde des Tickets nicht lesbar", error instanceof Error ? error.message : error);
    return [];
  }
}

export function parseSkillList(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const list: unknown = JSON.parse(value);
    return Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}
