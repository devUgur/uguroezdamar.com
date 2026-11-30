import type { Env } from "../env.ts";

/** Where a machine is in the step it works on: the job arrived, or the phase it last reported. */
export type MachinePhase = "started" | "source" | "coding" | "verify" | "delivering";

export interface MachineProgress {
  machine: string | null;
  phase: MachinePhase;
  /** When the phase and the job began (ms). */
  since: number;
  startedAt: number;
}

const REPORTED = new Set<string>(["source", "coding", "verify"]);

interface Entry {
  thread_id: string;
  ts: number | string;
  data: string | null;
}

/** The progress of each conversation from its events in order; a job that ended or got lost leaves none. */
export function progressFrom(entries: readonly Entry[], machines: ReadonlyMap<string, string>): Map<string, MachineProgress> {
  const found = new Map<string, MachineProgress>();
  for (const entry of entries) {
    let data: { phase?: unknown; step?: unknown; nodeId?: unknown };
    try {
      data = JSON.parse(entry.data ?? "{}") as typeof data;
    } catch {
      continue;
    }
    const ts = Number(entry.ts);
    const current = found.get(entry.thread_id);
    if (data.phase === "started") {
      found.set(entry.thread_id, { machine: machines.get(String(data.nodeId)) ?? null, phase: "started", since: ts, startedAt: ts });
    } else if (!current) {
      continue;
    } else if (data.phase === "progress" && REPORTED.has(String(data.step))) {
      if (current.phase !== data.step) found.set(entry.thread_id, { ...current, phase: data.step as MachinePhase, since: ts });
    } else if (data.phase === "committed") {
      found.set(entry.thread_id, { ...current, phase: "delivering", since: ts });
    } else if (data.phase === "lost" || data.phase === "discarded") {
      found.delete(entry.thread_id);
    }
  }
  return found;
}

/** Progress of the machines in the tenant's running steps, by conversation. */
export async function machineProgress(env: Env, tenantId: string): Promise<Map<string, MachineProgress>> {
  // IN and `+id`: found by thread and type, then sorted. As a join, or with a plain ORDER BY id, SQLite walks all events
  // of the tenant.
  const { results } = await env.DB.prepare(
    `SELECT thread_id, ts, data FROM events
      WHERE tenant_id = ? AND type = 'local_implementation'
        AND thread_id IN (SELECT thread_id FROM workflow_steps WHERE tenant_id = ? AND status = 'running')
      ORDER BY +id`,
  ).bind(tenantId, tenantId).all<Entry>();
  if (!results.length) return new Map();
  const machines = await env.DB.prepare("SELECT id, name FROM execution_nodes WHERE tenant_id = ?").bind(tenantId).all<{ id: string; name: string }>();
  return progressFrom(results, new Map(machines.results.map((machine) => [machine.id, machine.name])));
}
