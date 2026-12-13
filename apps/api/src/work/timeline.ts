import type { Env } from "../env.ts";

/**
 * The timeline of one ticket (efficiency plan E13). Everything here was recorded before and shown nowhere together:
 * each change of status with what caused it, the steps of its flows, its runs with their cost, the verdicts of the
 * QA, the actions a rule held back or refused, and the commits and pull requests tied to it. One list, oldest first.
 */
export type TimelineEntry = { at: number } & (
  | { kind: "status"; from: string; to: string; source: string; actor: string | null; reason: string | null }
  | { kind: "step"; step: string; agentId: string; status: string; attempt: number; summary: string | null; threadId: string; endedAt: number | null }
  | { kind: "run"; runId: string; agentId: string; status: string; steps: number; costUsd: number; endedAt: number | null }
  | { kind: "verdict"; verdict: string | null; status: string; summary: string | null; agentId: string }
  | { kind: "rule"; decision: string; tool: string; reason: string; agentId: string | null }
  | { kind: "link"; link: string; ref: string; title: string | null; state: string | null; url: string | null }
);

const LIMIT = 200;
/** Times in seconds (most tables) become milliseconds, as the runs and reviews store them. */
const ms = (value: number | null) => (value === null ? null : Number(value) < 100_000_000_000 ? Number(value) * 1000 : Number(value));
const firstLine = (value: string | null, max = 240) => (value ? (value.split("\n").find((line) => line.trim()) ?? "").trim().slice(0, max) || null : null);

export async function taskTimeline(env: Env, tenantId: string, taskId: string): Promise<TimelineEntry[]> {
  const db = env.DB;
  const [moves, steps, runs, reviews, rules, links] = await Promise.all([
    db.prepare(`SELECT from_status, to_status, source, actor, reason, at FROM task_transitions WHERE tenant_id = ? AND task_id = ? ORDER BY id LIMIT ${LIMIT}`)
      .bind(tenantId, taskId).all<{ from_status: string; to_status: string; source: string; actor: string | null; reason: string | null; at: number }>(),
    db.prepare(
      `SELECT s.step, s.agent_id, s.status, s.attempt, s.summary, s.thread_id, s.started_at, s.finished_at FROM workflow_steps s
         JOIN workflow_runs w ON w.tenant_id = s.tenant_id AND w.id = s.run_id
        WHERE s.tenant_id = ? AND w.task_id = ? ORDER BY s.started_at LIMIT ${LIMIT}`,
    ).bind(tenantId, taskId).all<{ step: string; agent_id: string; status: string; attempt: number; summary: string | null; thread_id: string; started_at: number; finished_at: number | null }>(),
    db.prepare(`SELECT id, agent_id, status, steps, cost_usd, started_at, ended_at FROM runs WHERE tenant_id = ? AND task_id = ? ORDER BY started_at LIMIT ${LIMIT}`)
      .bind(tenantId, taskId).all<{ id: string; agent_id: string; status: string; steps: number; cost_usd: number; started_at: number; ended_at: number | null }>(),
    db.prepare(`SELECT reviewer_agent_id, status, verdict, summary, created_at, completed_at FROM task_reviews WHERE tenant_id = ? AND task_id = ? ORDER BY created_at LIMIT ${LIMIT}`)
      .bind(tenantId, taskId).all<{ reviewer_agent_id: string; status: string; verdict: string | null; summary: string | null; created_at: number; completed_at: number | null }>(),
    // What a rule let through says nothing; what it held back for Ugur or refused is part of the ticket's story.
    db.prepare(
      `SELECT d.decision, d.tool, d.reason, d.agent_id, d.ts FROM policy_decisions d
         JOIN runs r ON r.tenant_id = d.tenant_id AND r.id = d.run_id
        WHERE d.tenant_id = ? AND r.task_id = ? AND d.decision IN ('approve', 'deny') ORDER BY d.ts LIMIT ${LIMIT}`,
    ).bind(tenantId, taskId).all<{ decision: string; tool: string; reason: string; agent_id: string | null; ts: number }>(),
    db.prepare(
      `SELECT l.kind, l.ref, l.created_at, c.subject, c.ci_state, p.title, p.state, p.url FROM work_links l
         LEFT JOIN git_commits c ON l.kind = 'commit' AND c.tenant_id = l.tenant_id AND c.project_id = l.project_id AND c.sha = l.ref
         LEFT JOIN pull_requests p ON l.kind = 'pull_request' AND p.tenant_id = l.tenant_id AND p.project_id = l.project_id AND p.number = CAST(CASE WHEN l.kind = 'pull_request' THEN l.ref ELSE '0' END AS INTEGER)
        WHERE l.tenant_id = ? AND l.task_id = ? AND l.kind IN ('commit', 'pull_request', 'deployment') ORDER BY l.created_at LIMIT ${LIMIT}`,
    ).bind(tenantId, taskId).all<{ kind: string; ref: string; created_at: number; subject: string | null; ci_state: string | null; title: string | null; state: string | null; url: string | null }>(),
  ]);
  const entries: TimelineEntry[] = [
    ...(moves.results ?? []).map((row): TimelineEntry => ({ kind: "status", at: ms(row.at)!, from: row.from_status, to: row.to_status, source: row.source, actor: row.actor, reason: row.reason })),
    ...(steps.results ?? []).map((row): TimelineEntry => ({ kind: "step", at: ms(row.started_at)!, step: row.step, agentId: row.agent_id, status: row.status, attempt: Number(row.attempt), summary: firstLine(row.summary), threadId: row.thread_id, endedAt: ms(row.finished_at) })),
    ...(runs.results ?? []).map((row): TimelineEntry => ({ kind: "run", at: ms(row.started_at)!, runId: row.id, agentId: row.agent_id, status: row.status, steps: Number(row.steps), costUsd: Number(row.cost_usd), endedAt: ms(row.ended_at) })),
    ...(reviews.results ?? []).map((row): TimelineEntry => ({ kind: "verdict", at: ms(row.completed_at ?? row.created_at)!, verdict: row.verdict, status: row.status, summary: firstLine(row.summary), agentId: row.reviewer_agent_id })),
    ...(rules.results ?? []).map((row): TimelineEntry => ({ kind: "rule", at: ms(row.ts)!, decision: row.decision, tool: row.tool, reason: row.reason.slice(0, 240), agentId: row.agent_id })),
    ...(links.results ?? []).map((row): TimelineEntry => ({ kind: "link", at: ms(row.created_at)!, link: row.kind, ref: row.ref, title: row.kind === "commit" ? row.subject : row.title, state: row.kind === "commit" ? row.ci_state : row.state, url: row.url })),
  ];
  // Stable for equal times: the order above is the order things happen in (status, then the step it started, then its run).
  return entries.map((entry, index) => ({ entry, index })).sort((a, b) => a.entry.at - b.entry.at || a.index - b.index).map(({ entry }) => entry);
}
