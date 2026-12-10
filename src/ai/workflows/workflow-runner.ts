import { createWorkflowRunRepository, type WorkflowRun } from '@/db/repositories/workflow-run-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { DEFAULT_AI_SETTINGS, isWorkflowOn, type AiSettings } from '@/domain/ai/ai-settings';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

import { workflowFor, type WorkflowId, type WorkflowTrigger } from './definitions';

/** Ended runs stay in the journal this long (D-134). */
export const JOURNAL_DAYS = 7;
const MAX_REFS = 4000;

/** Ids and file names only; anything else is refused before it reaches the journal. */
export type RunRefs = Readonly<Record<string, string | number | boolean | readonly string[] | null>>;

function refsText(refs: RunRefs): string {
  for (const value of Object.values(refs)) {
    if (typeof value === 'string' && value.length > 300) throw new RangeError('A run reference is too long');
    if (Array.isArray(value) && value.some((item) => typeof item !== 'string' || item.length > 300)) throw new RangeError('A run reference is not an id');
  }
  const text = JSON.stringify(refs);
  if (text.length > MAX_REFS) throw new RangeError('Run references are too long');
  return text;
}

/** One step of an app-run workflow: does its work and may add references for the journal. */
export type StepWork = () => Promise<RunRefs | void>;

export interface WorkflowRunner {
  /** Starts a run; null when the workflow is switched off or not built yet. */
  start(workflowId: WorkflowId, trigger: WorkflowTrigger, refs?: RunRefs): Promise<string | null>;
  checkpoint(runId: string, stepIndex: number, status: 'running' | 'waiting_user', refs?: RunRefs): Promise<void>;
  finish(runId: string, status: 'done' | 'stopped' | 'discarded', reason?: string): Promise<boolean>;
  /** Runs every step in order, checkpointing after each; a failing step stops the run. */
  runAll(workflowId: WorkflowId, trigger: WorkflowTrigger, steps: readonly StepWork[]): Promise<'done' | 'stopped' | 'off'>;
  /** Startup: runs that were going when the app stopped become interrupted. */
  sweep(): Promise<number>;
  /** Interrupted runs the user started and can continue (D-135), newest first. */
  resumable(): Promise<WorkflowRun[]>;
  recent(limit: number): Promise<WorkflowRun[]>;
  lastDone(workflowId: WorkflowId): Promise<WorkflowRun | null>;
  prune(): Promise<void>;
}

/**
 * The workflow runner (D-128, D-134): a fixed walk over a built-in workflow's steps with a
 * checkpoint after each. Journal writes never stop the user's own action: callers ignore their
 * failures, and the app works the same with every workflow off.
 */
export function createWorkflowRunner(db: SqlExecutor, newId: () => string, options: { readonly clock?: Clock; readonly ai?: () => AiSettings } = {}): WorkflowRunner {
  const clock = options.clock ?? systemClock;
  const ai = options.ai ?? (() => DEFAULT_AI_SETTINGS);
  const repository = createWorkflowRunRepository(db);
  const now = () => toUtcTimestamp(clock());

  const start: WorkflowRunner['start'] = async (workflowId, trigger, refs = {}) => {
    const workflow = workflowFor(workflowId);
    if (workflow.status !== 'ready' || !isWorkflowOn(ai(), workflowId)) return null;
    const id = newId();
    await repository.insert({ id, workflowId, trigger, stepCount: workflow.steps.length, refs: refsText(refs) }, now());
    return id;
  };

  const checkpoint: WorkflowRunner['checkpoint'] = async (runId, stepIndex, status, refs) => {
    await repository.checkpoint(runId, stepIndex, status, refs === undefined ? null : refsText(refs), now());
  };

  return {
    start,
    checkpoint,
    finish: (runId, status, reason) => repository.end(runId, status, reason ?? null, now()),
    async runAll(workflowId, trigger, steps) {
      const runId = await start(workflowId, trigger);
      if (runId === null) return 'off';
      let refs: Record<string, RunRefs[string]> = {};
      for (const [index, step] of steps.entries()) {
        try {
          const added = await step();
          if (added) refs = { ...refs, ...added };
        } catch {
          await repository.end(runId, 'stopped', 'step_failed', now());
          return 'stopped';
        }
        await checkpoint(runId, index + 1, 'running', refs);
      }
      await repository.end(runId, 'done', null, now());
      return 'done';
    },
    sweep: () => repository.markInterrupted(now()),
    async resumable() {
      const runs = await repository.listByStatus('interrupted', 5);
      return runs.filter((run) => workflowFor(run.workflowId).resumable && run.refs.attach !== true && Array.isArray(run.refs.photos) && run.refs.photos.length > 0);
    },
    recent: (limit) => repository.recent(limit),
    lastDone: (workflowId) => repository.lastDone(workflowId),
    prune: () => repository.prune(toUtcTimestamp(new Date(clock().getTime() - JOURNAL_DAYS * 86_400_000))),
  };
}
