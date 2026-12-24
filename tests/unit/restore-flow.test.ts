import type { BackupSummary, LedgerSummary } from '@/db/backup';
import { INITIAL_RESTORE, pickedFileOf, restoreReducer, type RestoreEvent, type RestoreState } from '@/features/backup/restore-flow';

const FILE = { path: '/cache/backup-inbox/picked.plbackup', name: 'ledger.plbackup' };
const BACKUP: BackupSummary = {
  formatVersion: 1,
  schemaVersion: 5,
  appVersion: '0.1.0',
  writtenAt: '2026-12-10T00:00:00.000Z',
  transactionCount: 12,
  firstDate: '2026-01-01',
  lastDate: '2026-12-01',
  receiptCount: 1, currency: 'BDT',
};
const CURRENT: LedgerSummary = { transactionCount: 3, firstDate: null, lastDate: null, receiptCount: 0 };

const run = (events: RestoreEvent[], from: RestoreState = INITIAL_RESTORE) => events.reduce(restoreReducer, from);

describe('restore flow', () => {
  it('goes pick → check → compare → confirm → done, in that order only', () => {
    const state = run([
      { type: 'picked', file: FILE },
      { type: 'check' },
      { type: 'checked', result: { backup: BACKUP, current: CURRENT } },
      { type: 'confirm' },
      { type: 'restored', backup: BACKUP },
    ]);
    expect(state).toEqual({ step: 'done', backup: BACKUP });
  });

  it('cannot confirm or restore before the file was checked', () => {
    expect(run([{ type: 'picked', file: FILE }, { type: 'confirm' }]).step).toBe('picked');
    expect(run([{ type: 'confirm' }, { type: 'restored', backup: BACKUP }])).toEqual(INITIAL_RESTORE);
  });

  it('returns to the passphrase with the error after a failed check', () => {
    const state = run([{ type: 'picked', file: FILE }, { type: 'check' }, { type: 'check_failed', error: 'CANNOT_OPEN' }]);
    expect(state).toEqual({ step: 'picked', file: FILE, error: 'CANNOT_OPEN' });
    expect(restoreReducer(state, { type: 'check' }).step).toBe('checking');
  });

  it('ignores reset, a new pick and a second confirm while restoring', () => {
    const restoring = run([
      { type: 'picked', file: FILE },
      { type: 'check' },
      { type: 'checked', result: { backup: BACKUP, current: CURRENT } },
      { type: 'confirm' },
    ]);
    expect(restoring.step).toBe('restoring');
    expect(restoreReducer(restoring, { type: 'reset' })).toBe(restoring);
    expect(restoreReducer(restoring, { type: 'picked', file: FILE })).toBe(restoring);
    expect(restoreReducer(restoring, { type: 'confirm' })).toBe(restoring);
    expect(restoreReducer(restoring, { type: 'restore_failed', error: 'RESTORE_FAILED' })).toEqual({
      step: 'failed',
      error: 'RESTORE_FAILED',
    });
  });

  it('reports a failed pick and lets the user pick again', () => {
    const failed = run([{ type: 'pick_failed', error: 'generic' }]);
    expect(failed).toEqual({ step: 'failed', error: 'generic' });
    expect(restoreReducer(failed, { type: 'picked', file: FILE }).step).toBe('picked');
  });

  it('knows which private copy to delete', () => {
    expect(pickedFileOf(INITIAL_RESTORE)).toBeNull();
    expect(pickedFileOf(run([{ type: 'picked', file: FILE }]))).toBe(FILE);
    expect(pickedFileOf({ step: 'done', backup: BACKUP })).toBeNull();
  });
});
