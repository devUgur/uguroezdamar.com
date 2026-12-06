import type { Env } from "../env.ts";
import { SKILLS } from "../skills/catalog.ts";
import { FLOWS, stepAgent } from "../workflow/flows.ts";

/**
 * What an employee can do and has done, for the profile in the Office: the skills that apply to the role, the
 * workflows it takes a step in, what it remembers per project, and its latest runs. Read from where the runtime reads
 * it (skills/catalog.ts, workflow/flows.ts, working_memory, runs), so the profile cannot say something the agent does
 * not do.
 */
export interface AgentProfile {
  skills: { id: string; description: string; steps: string[]; profiles: string[]; rules: string[] }[];
  workflows: { kind: string; steps: { id: string; label: string; agentId: string; mine: boolean }[] }[];
  memory: {
    /** The agent's own notes per project, as the runtime puts them into every run there. */
    working: { projectId: string; project: string; content: string; version: number; updatedAt: number }[];
    /** Notes of a project that every agent working there reads. */
    shared: { projectId: string; project: string; notes: number }[];
  };
  runs: {
    total: number;
    done: number;
    failed: number;
    latest: { id: string; kind: string; status: string; startedAt: number; endedAt: number | null; projectId: string | null; title: string | null; seatId: string | null; modelCalls: number; toolCalls: number; tokensIn: number; tokensOut: number; costUsd: number }[];
  };
}

const LATEST_RUNS = 12;

export async function agentProfile(env: Env, tenantId: string, agentId: string): Promise<AgentProfile> {
  const [working, shared, counts, latest] = await Promise.all([
    env.DB.prepare(
      `SELECT w.project_id, COALESCE(p.name, w.project_id) AS project, w.content, w.version, w.updated_at
         FROM working_memory w LEFT JOIN projects p ON p.tenant_id = w.tenant_id AND p.id = w.project_id
        WHERE w.tenant_id = ? AND w.agent_id = ? ORDER BY w.updated_at DESC LIMIT 20`,
    ).bind(tenantId, agentId).all<{ project_id: string; project: string; content: string; version: number; updated_at: number }>(),
    env.DB.prepare(
      `SELECT m.project_id, COALESCE(p.name, m.project_id) AS project, COUNT(*) AS notes
         FROM memories m LEFT JOIN projects p ON p.tenant_id = m.tenant_id AND p.id = m.project_id
        WHERE m.tenant_id = ? AND m.project_id IS NOT NULL GROUP BY m.project_id, p.name ORDER BY notes DESC LIMIT 20`,
    ).bind(tenantId).all<{ project_id: string; project: string; notes: number }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed FROM runs WHERE tenant_id = ? AND agent_id = ?",
    ).bind(tenantId, agentId).first<{ total: number; done: number | null; failed: number | null }>(),
    env.DB.prepare(
      `SELECT r.id, r.kind, r.status, r.started_at, r.ended_at, r.project_id, r.seat_id, r.model_calls, r.tool_calls, r.tokens_in, r.tokens_out, r.cost_usd,
              COALESCE(t.title, th.title) AS title
         FROM runs r
         LEFT JOIN tasks t ON t.tenant_id = r.tenant_id AND t.id = r.task_id
         LEFT JOIN threads th ON th.tenant_id = r.tenant_id AND th.id = r.thread_id
        WHERE r.tenant_id = ? AND r.agent_id = ? ORDER BY r.started_at DESC LIMIT ?`,
    ).bind(tenantId, agentId, LATEST_RUNS).all<{ id: string; kind: string; status: string; started_at: number; ended_at: number | null; project_id: string | null; seat_id: string | null; model_calls: number; tool_calls: number; tokens_in: number; tokens_out: number; cost_usd: number; title: string | null }>(),
  ]);

  return {
    // A skill without roles is for every role.
    skills: SKILLS.filter((skill) => !skill.roles?.length || skill.roles.includes(agentId)).map((skill) => ({
      id: skill.id,
      description: skill.description,
      steps: [...(skill.steps ?? [])],
      profiles: [...(skill.profiles ?? [])],
      rules: [...skill.rules],
    })),
    // A code step belongs to every role that builds tickets (O3): it goes to the ticket's role.
    workflows: Object.entries(FLOWS)
      .filter(([, steps]) => steps.some((step) => step.agentId === agentId || stepAgent(step, agentId) === agentId))
      .map(([kind, steps]) => ({ kind, steps: steps.map((step) => ({ id: step.id, label: step.label, agentId: stepAgent(step, agentId), mine: stepAgent(step, agentId) === agentId })) })),
    memory: {
      working: working.results.map((row) => ({ projectId: row.project_id, project: row.project, content: row.content, version: Number(row.version), updatedAt: Number(row.updated_at) })),
      shared: shared.results.map((row) => ({ projectId: row.project_id, project: row.project, notes: Number(row.notes) })),
    },
    runs: {
      total: Number(counts?.total ?? 0),
      done: Number(counts?.done ?? 0),
      failed: Number(counts?.failed ?? 0),
      latest: latest.results.map((row) => ({
        id: row.id,
        kind: row.kind,
        status: row.status,
        startedAt: Number(row.started_at),
        endedAt: row.ended_at === null ? null : Number(row.ended_at),
        projectId: row.project_id,
        title: row.title,
        seatId: row.seat_id,
        modelCalls: Number(row.model_calls),
        toolCalls: Number(row.tool_calls),
        tokensIn: Number(row.tokens_in),
        tokensOut: Number(row.tokens_out),
        costUsd: Number(row.cost_usd),
      })),
    },
  };
}
