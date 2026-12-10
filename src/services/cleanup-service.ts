import { createCleanupRepository, type CleanupCounts } from '@/db/repositories/cleanup-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

/** Deleted items are kept this long before the user may clean them up (the M4b purge policy). */
export const PURGE_AFTER_DAYS = 90;

export interface CleanupService {
  /** What a clean-up would remove now; nothing is removed. */
  preview(): Promise<CleanupCounts>;
  /** Removes it for good, in one transaction. Only ever called after the user confirms. */
  cleanUp(): Promise<CleanupCounts>;
}

/**
 * The purge policy, shown to the user in Settings › Backup & export. Nothing is ever removed
 * automatically (AGENTS.md invariant 7): only when the user taps Clean up and confirms.
 */
export function createCleanupService(db: SqlExecutor, clock: Clock = systemClock): CleanupService {
  const cutoff = () => toUtcTimestamp(new Date(clock().getTime() - PURGE_AFTER_DAYS * 86_400_000));
  return {
    preview: () => createCleanupRepository(db).count(cutoff()),
    cleanUp: () => db.transaction((tx) => createCleanupRepository(tx).purge(cutoff())),
  };
}
