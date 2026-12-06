import type { SqlPort, SqlStatement } from "../platform/ports.ts";
import type { WorkflowRunRow } from "./steps.ts";

/** The statuses of a run that is not over, as an SQL list. */
export const OPEN = "('running', 'waiting_owner', 'awaiting_acceptance')";
const COLUMNS = "id, tenant_id, task_id, project_id, status, kind, step, rework";
/** A run's note is shown to Ugur; longer reasons are cut here, once. */
const NOTE = 2_000;

type RunKey = Pick<WorkflowRunRow, "tenant_id" | "id">;

/**
 * The storage of workflow runs and their step attempts (ADR 0056, A3): every statement on `workflow_runs` the engine
 * needs, in one place and in the words of the engine. Methods that end in `Statement` return the bound statement for
 * a batch; all others run it. Queries across several domains (sprints, the board) stay where they are read.
 */
export class WorkflowRuns {
  constructor(private readonly db: SqlPort) {}

  /** The open run of a task or initiative, if any. */
  open(tenantId: string, taskId: string): Promise<WorkflowRunRow | null> {
    return this.db.prepare(`SELECT ${COLUMNS} FROM workflow_runs WHERE tenant_id = ? AND task_id = ? AND status IN ${OPEN}`)
      .bind(tenantId, taskId)
      .first<WorkflowRunRow>();
  }

  get(tenantId: string, id: string): Promise<WorkflowRunRow | null> {
    return this.db.prepare(`SELECT ${COLUMNS} FROM workflow_runs WHERE tenant_id = ? AND id = ?`).bind(tenantId, id).first<WorkflowRunRow>();
  }

  async create(run: WorkflowRunRow, startedBy: string): Promise<void> {
    await this.db.prepare("INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(run.id, run.tenant_id, run.task_id, run.project_id, run.kind, run.status, run.step, startedBy)
      .run();
  }

  async note(run: RunKey): Promise<string | null> {
    const row = await this.db.prepare("SELECT note FROM workflow_runs WHERE tenant_id = ? AND id = ?").bind(run.tenant_id, run.id).first<{ note: string | null }>();
    return row?.note ?? null;
  }

  /** Sets the note; `touch` also marks the run as changed (the board orders by it). */
  async setNote(run: RunKey, note: string, touch = true): Promise<void> {
    const updated = touch ? ", updated_at = unixepoch()" : "";
    await this.db.prepare(`UPDATE workflow_runs SET note = ?${updated} WHERE tenant_id = ? AND id = ?`).bind(note.slice(0, NOTE), run.tenant_id, run.id).run();
  }

  /** A new status; a given note replaces the old one (null clears it), no note keeps it. */
  async setStatus(run: RunKey, status: string, note?: string | null): Promise<void> {
    await this.setStatusStatement(run, status, note).run();
  }

  setStatusStatement(run: RunKey, status: string, note?: string | null): SqlStatement {
    if (note === undefined) {
      return this.db.prepare("UPDATE workflow_runs SET status = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?").bind(status, run.tenant_id, run.id);
    }
    return this.db.prepare("UPDATE workflow_runs SET status = ?, note = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?")
      .bind(status, note === null ? null : note.slice(0, NOTE), run.tenant_id, run.id);
  }

  /** Moves a run from one status to another only if it is still in the first; false when someone else was quicker. */
  async claim(run: RunKey, from: string, to: string): Promise<boolean> {
    const result = await this.db.prepare("UPDATE workflow_runs SET status = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status = ?")
      .bind(to, run.tenant_id, run.id, from)
      .run();
    return Boolean(result.meta.changes);
  }

  /** The run is at this step, running; the note says what it waits for, null when it waits for nothing. */
  async moveTo(run: RunKey, step: string, note: string | null): Promise<void> {
    await this.db.prepare("UPDATE workflow_runs SET step = ?, status = 'running', note = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?")
      .bind(step, note === null ? null : note.slice(0, NOTE), run.tenant_id, run.id)
      .run();
  }

  async addRework(run: RunKey): Promise<void> {
    await this.addReworkStatement(run).run();
  }

  addReworkStatement(run: RunKey): SqlStatement {
    return this.db.prepare("UPDATE workflow_runs SET rework = rework + 1 WHERE tenant_id = ? AND id = ?").bind(run.tenant_id, run.id);
  }

  /** How often a step of this run has started. */
  async attempts(run: RunKey, step: string): Promise<number> {
    const row = await this.db.prepare("SELECT COUNT(*) AS n FROM workflow_steps WHERE tenant_id = ? AND run_id = ? AND step = ?").bind(run.tenant_id, run.id, step).first<{ n: number }>();
    return row?.n ?? 0;
  }

  /** Rounds of a step in a row, counted since the last round of `reset` (the code since the last verdict). */
  async roundsSince(run: RunKey, step: string, reset: string | null): Promise<number> {
    const row = await this.db.prepare(
      `SELECT COUNT(*) AS n FROM workflow_steps WHERE tenant_id = ? AND run_id = ? AND step = ?
         AND rowid > COALESCE((SELECT MAX(rowid) FROM workflow_steps WHERE tenant_id = ? AND run_id = ? AND step = ?), 0)`,
    ).bind(run.tenant_id, run.id, step, run.tenant_id, run.id, reset ?? "").first<{ n: number }>();
    return row?.n ?? 0;
  }
}

/** The workflow runs of this database. */
export const workflowRuns = (db: SqlPort) => new WorkflowRuns(db);
