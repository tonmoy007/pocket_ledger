import type { SqlExecutor } from '../sql-executor';

/**
 * The purge policy (SRS §6.3, M4b), as fixed SQL. Only what the user deleted, and only once
 * `cutoff` has passed:
 * - entries deleted before the cutoff that nothing else still points to (a receipt link, a bill
 *   payment, a Pocket Check or a salary split keeps the entry, deleted, as it is);
 * - receipt links removed before the cutoff;
 * - the change history (action log) older than the cutoff, which only Undo right after a change
 *   reads.
 * Receipts and their photos are not purged here.
 */
const PURGEABLE_ENTRIES = `
  FROM transactions t
 WHERE t.deleted_at IS NOT NULL AND t.deleted_at < ?
   AND NOT EXISTS (SELECT 1 FROM transaction_receipts r WHERE r.transaction_id = t.id AND (r.deleted_at IS NULL OR r.deleted_at >= ?))
   AND NOT EXISTS (SELECT 1 FROM recurring_occurrences o WHERE o.transaction_id = t.id)
   AND NOT EXISTS (SELECT 1 FROM reconcile_links l WHERE l.transaction_id = t.id)
   AND NOT EXISTS (SELECT 1 FROM pot_allocations a WHERE a.income_transaction_id = t.id)`;

export interface CleanupCounts {
  readonly entries: number;
  readonly links: number;
  readonly history: number;
}

export interface CleanupRepository {
  count(cutoffIso: string): Promise<CleanupCounts>;
  /** Run inside one transaction. */
  purge(cutoffIso: string): Promise<CleanupCounts>;
}

export function createCleanupRepository(db: SqlExecutor): CleanupRepository {
  return {
    async count(cutoff) {
      const row = await db.getFirst<{ entries: number; links: number; history: number }>(
        `SELECT (SELECT COUNT(*) ${PURGEABLE_ENTRIES}) AS entries,
                (SELECT COUNT(*) FROM transaction_receipts WHERE deleted_at IS NOT NULL AND deleted_at < ?) AS links,
                (SELECT COUNT(*) FROM action_logs WHERE created_at < ?) AS history`,
        [cutoff, cutoff, cutoff, cutoff],
      );
      return { entries: row?.entries ?? 0, links: row?.links ?? 0, history: row?.history ?? 0 };
    },
    async purge(cutoff) {
      const links = await db.run('DELETE FROM transaction_receipts WHERE deleted_at IS NOT NULL AND deleted_at < ?', [cutoff]);
      const entries = await db.run(`DELETE FROM transactions WHERE id IN (SELECT t.id ${PURGEABLE_ENTRIES})`, [cutoff, cutoff]);
      const history = await db.run('DELETE FROM action_logs WHERE created_at < ?', [cutoff]);
      return { entries: entries.changes, links: links.changes, history: history.changes };
    },
  };
}
