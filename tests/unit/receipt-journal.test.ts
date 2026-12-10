import { createReceiptJournal, journalActions, REVIEW_STEP, type ScanSnapshot } from '@/ai/workflows/receipt-journal';
import type { WorkflowRunner } from '@/ai/workflows/workflow-runner';

const idle: ScanSnapshot = { session: 1, phase: 'idle', photos: [], outcome: null, target: null, justSaved: null, justAttached: null };
const processing: ScanSnapshot = { ...idle, session: 2, phase: 'processing', photos: ['a.jpg', 'b.jpg'] };
const review: ScanSnapshot = { ...processing, phase: 'review', outcome: { images: [{ uri: 'a-ready.jpg' }, { uri: 'b-ready.jpg' }] } };

describe('receipt run journal', () => {
  it('starts on scan, waits at review, ends done on save and stopped when left', () => {
    expect(journalActions(idle, processing)).toEqual([{ kind: 'start', photos: ['a.jpg', 'b.jpg'], attach: false }]);
    expect(journalActions(processing, review)).toEqual([{ kind: 'review', photos: ['a-ready.jpg', 'b-ready.jpg'], attach: false }]);
    expect(journalActions(review, { ...idle, session: 3, justSaved: { id: 'x' } })).toEqual([{ kind: 'end', status: 'done' }]);
    expect(journalActions(review, { ...idle, session: 3 })).toEqual([{ kind: 'end', status: 'stopped' }]);
    expect(journalActions(idle, { ...idle })).toEqual([]);
  });

  it('marks a scan for an existing entry as attach, and ends an old scan when a new one starts', () => {
    expect(journalActions(idle, { ...processing, target: { transactionId: 't' } })).toEqual([{ kind: 'start', photos: ['a.jpg', 'b.jpg'], attach: true }]);
    expect(journalActions(review, { ...processing, session: 9 })).toEqual([
      { kind: 'end', status: 'stopped' },
      { kind: 'start', photos: ['a.jpg', 'b.jpg'], attach: false },
    ]);
  });

  it('drives the runner in order and ignores journal failures', async () => {
    const calls: string[] = [];
    const runner = {
      start: async () => {
        calls.push('start');
        return 'run-1';
      },
      checkpoint: async (_id: string, step: number, status: string) => void calls.push(`checkpoint ${step} ${status}`),
      finish: async (_id: string, status: string) => {
        calls.push(`finish ${status}`);
        throw new Error('disk full');
      },
    } as unknown as WorkflowRunner;
    const journal = createReceiptJournal(runner);
    await journal(idle, processing);
    await journal(processing, review);
    await expect(journal(review, { ...idle, session: 3, justSaved: {} })).resolves.toBeUndefined();
    expect(calls).toEqual(['start', `checkpoint ${REVIEW_STEP} waiting_user`, 'finish done']);
  });
});
