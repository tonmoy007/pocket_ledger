import type { WorkflowRunner } from './workflow-runner';

/** The parts of the scan store the journal reads. */
export interface ScanSnapshot {
  readonly session: number;
  readonly phase: 'idle' | 'processing' | 'review';
  readonly photos: readonly string[];
  readonly outcome: { readonly images: readonly { readonly uri: string }[] } | null;
  readonly target: unknown;
  readonly justSaved: unknown;
  readonly justAttached: unknown;
}

export type JournalAction =
  | { readonly kind: 'start'; readonly photos: readonly string[]; readonly attach: boolean }
  | { readonly kind: 'review'; readonly photos: readonly string[]; readonly attach: boolean }
  | { readonly kind: 'end'; readonly status: 'done' | 'stopped' };

/** Index of the review step in Receipt to entry (read, shop, lines, logged, review, save). */
export const REVIEW_STEP = 4;

/** What a change of the scan store means for the Receipt to entry run (D-134). */
export function journalActions(previous: ScanSnapshot, next: ScanSnapshot): JournalAction[] {
  const actions: JournalAction[] = [];
  const attach = next.target !== null && next.target !== undefined;
  if (next.session !== previous.session && previous.phase !== 'idle' && next.phase === 'processing') actions.push({ kind: 'end', status: 'stopped' });
  if (next.phase === 'processing' && (previous.phase !== 'processing' || next.session !== previous.session)) {
    actions.push({ kind: 'start', photos: next.photos.slice(0, 8), attach });
  }
  if (next.phase === 'review' && previous.phase === 'processing' && next.outcome !== null) {
    actions.push({ kind: 'review', photos: next.outcome.images.map((image) => image.uri).slice(0, 8), attach });
  }
  if (next.phase === 'idle' && previous.phase !== 'idle') {
    const finished = (next.justSaved !== null && next.justSaved !== previous.justSaved) || (next.justAttached !== null && next.justAttached !== previous.justAttached);
    actions.push({ kind: 'end', status: finished ? 'done' : 'stopped' });
  }
  return actions;
}

/**
 * Follows the receipt scan and keeps its run journal: started on scan, checkpointed at review
 * (waiting for the user), ended on save or when the scan is left. Journal failures are ignored: the
 * scan itself never waits on them.
 */
export function createReceiptJournal(runner: WorkflowRunner): (previous: ScanSnapshot, next: ScanSnapshot) => Promise<void> {
  let queue: Promise<void> = Promise.resolve();
  let runId: string | null = null;
  return (previous, next) => {
    const actions = journalActions(previous, next);
    if (actions.length === 0) return queue;
    queue = queue.then(async () => {
      for (const action of actions) {
        try {
          if (action.kind === 'start') runId = await runner.start('receipt_to_entry', 'after_scan', { photos: [...action.photos], attach: action.attach });
          else if (action.kind === 'review' && runId !== null) await runner.checkpoint(runId, REVIEW_STEP, 'waiting_user', { photos: [...action.photos], attach: action.attach });
          else if (action.kind === 'end' && runId !== null) {
            await runner.finish(runId, action.status);
            runId = null;
          }
        } catch {
          // The journal is a convenience; the scan goes on without it.
        }
      }
    });
    return queue;
  };
}
