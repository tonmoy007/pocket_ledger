import { summarizeLedger, type LedgerSummary } from '@/db/backup';
import { compactDatabase, eraseAllData } from '@/db/reset';
import type { SqlExecutor } from '@/db/sql-executor';
import { systemClock, type Clock } from '@/utils/clock';

/** Everything the app keeps outside the database. The Expo implementation is `expo-reset-files.ts`. */
export interface ResetFiles {
  /** One task per kind of file. Each deletes all of its kind and rejects when something is left. */
  readonly removals: readonly (() => Promise<void>)[];
}

export type ResetErrorCode =
  /** A scanned receipt is waiting to be saved or discarded. */
  | 'SCAN_OPEN'
  /** A model file is being copied in. */
  | 'IMPORT_RUNNING'
  | 'FAILED';

/** In every case nothing was deleted. */
export class ResetError extends Error {
  constructor(
    readonly code: ResetErrorCode,
    options?: { cause?: unknown },
  ) {
    super(`Reset failed: ${code}`, options);
    this.name = 'ResetError';
  }
}

export interface ResetResult {
  /** The ledger is empty, but some photos or other files could not be deleted. */
  readonly filesLeft: boolean;
}

export interface ResetService {
  currentLedger(): Promise<LedgerSummary>;
  /**
   * Deletes all data in the app (D-244). The database goes first, in one transaction, then the files:
   * a photo without its receipt can be deleted by resetting again, a receipt without its photo is damage.
   */
  resetAll(): Promise<ResetResult>;
}

export interface ResetServiceDeps {
  readonly db: SqlExecutor;
  readonly files: ResetFiles;
  readonly scanOpen: () => boolean;
  readonly importRunning: () => boolean;
  /** Reloads stores that hold ledger data (settings, undo offers, widgets). */
  readonly reload: () => Promise<void>;
  readonly clock?: Clock;
}

export function createResetService({ db, files, scanOpen, importRunning, reload, clock = systemClock }: ResetServiceDeps): ResetService {
  return {
    currentLedger: () => summarizeLedger(db),

    async resetAll() {
      if (scanOpen()) throw new ResetError('SCAN_OPEN');
      if (importRunning()) throw new ResetError('IMPORT_RUNNING');
      try {
        await eraseAllData(db, clock);
      } catch (cause) {
        throw new ResetError('FAILED', { cause });
      }
      // From here on the data is gone: nothing below may be reported as "nothing was deleted".
      const results = await Promise.allSettled(files.removals.map(async (remove) => remove()));
      await compactDatabase(db);
      await reload().catch(() => undefined);
      return { filesLeft: results.some((result) => result.status === 'rejected') };
    },
  };
}
