import type { RunStatus, WorkflowId, WorkflowTrigger } from '@/ai/workflows/definitions';

import type { SqlExecutor } from '../sql-executor';

/** The run journal (D-134, migration 011). `refs` holds ids and photo file names only. */
export interface WorkflowRun {
  readonly id: string;
  readonly workflowId: WorkflowId;
  readonly trigger: WorkflowTrigger;
  readonly status: RunStatus;
  readonly stepIndex: number;
  readonly stepCount: number;
  readonly refs: Readonly<Record<string, unknown>>;
  readonly startedAt: string;
  readonly updatedAt: string;
  readonly endedAt: string | null;
  readonly endedReason: string | null;
}

interface RunRow {
  id: string;
  workflow_id: WorkflowId;
  trigger: WorkflowTrigger;
  status: RunStatus;
  step_index: number;
  step_count: number;
  refs: string;
  started_at: string;
  updated_at: string;
  ended_at: string | null;
  ended_reason: string | null;
}

const COLUMNS = 'id, workflow_id, trigger, status, step_index, step_count, refs, started_at, updated_at, ended_at, ended_reason';

function parseRefs(text: string): Readonly<Record<string, unknown>> {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function toRun(row: RunRow): WorkflowRun {
  return {
    id: row.id,
    workflowId: row.workflow_id,
    trigger: row.trigger,
    status: row.status,
    stepIndex: row.step_index,
    stepCount: row.step_count,
    refs: parseRefs(row.refs),
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    endedAt: row.ended_at,
    endedReason: row.ended_reason,
  };
}

export interface WorkflowRunRepository {
  insert(run: { readonly id: string; readonly workflowId: WorkflowId; readonly trigger: WorkflowTrigger; readonly stepCount: number; readonly refs: string }, now: string): Promise<void>;
  checkpoint(id: string, stepIndex: number, status: 'running' | 'waiting_user', refs: string | null, now: string): Promise<void>;
  /** Ends a run that has not ended yet; false when it had already ended. */
  end(id: string, status: 'done' | 'stopped' | 'discarded', reason: string | null, now: string): Promise<boolean>;
  find(id: string): Promise<WorkflowRun | null>;
  /** Runs left running or waiting when the app stopped become `interrupted`; returns how many. */
  markInterrupted(now: string): Promise<number>;
  listByStatus(status: RunStatus, limit: number): Promise<WorkflowRun[]>;
  recent(limit: number): Promise<WorkflowRun[]>;
  /** The newest run of a workflow that finished `done`. */
  lastDone(workflowId: WorkflowId): Promise<WorkflowRun | null>;
  /** Clears runs that ended before `beforeIso`, keeping each workflow's newest finished run. */
  prune(beforeIso: string): Promise<void>;
}

export function createWorkflowRunRepository(db: SqlExecutor): WorkflowRunRepository {
  return {
    async insert(run, now) {
      await db.run(
        `INSERT INTO workflow_runs (id, workflow_id, trigger, status, step_index, step_count, refs, started_at, updated_at)
         VALUES (?, ?, ?, 'running', 0, ?, ?, ?, ?)`,
        [run.id, run.workflowId, run.trigger, run.stepCount, run.refs, now, now],
      );
    },
    async checkpoint(id, stepIndex, status, refs, now) {
      await db.run(
        `UPDATE workflow_runs SET step_index = ?, status = ?, refs = COALESCE(?, refs), updated_at = ?
          WHERE id = ? AND ended_at IS NULL`,
        [stepIndex, status, refs, now, id],
      );
    },
    async end(id, status, reason, now) {
      const result = await db.run(
        `UPDATE workflow_runs
            SET status = ?, ended_reason = ?, ended_at = ?, updated_at = ?,
                step_index = CASE WHEN ? = 'done' THEN step_count ELSE step_index END
          WHERE id = ? AND ended_at IS NULL`,
        [status, reason, now, now, status, id],
      );
      return result.changes > 0;
    },
    async find(id) {
      const row = await db.getFirst<RunRow>(`SELECT ${COLUMNS} FROM workflow_runs WHERE id = ?`, [id]);
      return row === null ? null : toRun(row);
    },
    async markInterrupted(now) {
      const result = await db.run(
        `UPDATE workflow_runs SET status = 'interrupted', updated_at = ?
          WHERE ended_at IS NULL AND status IN ('running', 'waiting_user')`,
        [now],
      );
      return result.changes;
    },
    async listByStatus(status, limit) {
      const rows = await db.getAll<RunRow>(`SELECT ${COLUMNS} FROM workflow_runs WHERE status = ? ORDER BY updated_at DESC, id LIMIT ?`, [status, limit]);
      return rows.map(toRun);
    },
    async recent(limit) {
      const rows = await db.getAll<RunRow>(`SELECT ${COLUMNS} FROM workflow_runs ORDER BY started_at DESC, rowid DESC LIMIT ?`, [limit]);
      return rows.map(toRun);
    },
    async lastDone(workflowId) {
      const row = await db.getFirst<RunRow>(
        `SELECT ${COLUMNS} FROM workflow_runs WHERE workflow_id = ? AND status = 'done' ORDER BY started_at DESC, rowid DESC LIMIT 1`,
        [workflowId],
      );
      return row === null ? null : toRun(row);
    },
    async prune(beforeIso) {
      await db.run(
        `DELETE FROM workflow_runs
          WHERE updated_at < ? AND status NOT IN ('running', 'waiting_user')
            AND id NOT IN (SELECT last_id FROM (
                  SELECT (SELECT x.id FROM workflow_runs x
                           WHERE x.workflow_id = w.workflow_id AND x.status = 'done'
                           ORDER BY x.started_at DESC, x.rowid DESC LIMIT 1) AS last_id
                    FROM (SELECT DISTINCT workflow_id FROM workflow_runs) w)
                 WHERE last_id IS NOT NULL)`,
        [beforeIso],
      );
    },
  };
}
