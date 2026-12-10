import type { SqlExecutor } from '../sql-executor';

/**
 * `derived_cache` (D-53): figures computed from the ledger, valid only for the `ledger_version` and
 * local day they were computed for. The table is not backed up and holds nothing that cannot be
 * computed again.
 */
export interface DerivedCacheRepository {
  /** The current write counter of the ledger (`ledger_state`, bumped by triggers on every ledger write). */
  ledgerVersion(): Promise<number>;
  /** The stored value for `key`, or null when there is none for this exact version and day. */
  read(key: string, ledgerVersion: number, day: string): Promise<string | null>;
  /** Stores a value and deletes every row computed for another version or day. */
  write(key: string, ledgerVersion: number, day: string, value: string, now: string): Promise<void>;
  /** Deletes every cached figure. */
  clear(): Promise<void>;
}

export function createDerivedCacheRepository(db: SqlExecutor): DerivedCacheRepository {
  return {
    async ledgerVersion() {
      const row = await db.getFirst<{ v: number }>('SELECT ledger_version AS v FROM ledger_state WHERE id = 1');
      if (row === null) throw new Error('ledger_state has no row');
      return row.v;
    },

    async read(key, ledgerVersion, day) {
      const row = await db.getFirst<{ value: string }>(
        'SELECT value FROM derived_cache WHERE key = ? AND ledger_version = ? AND day = ?',
        [key, ledgerVersion, day],
      );
      return row?.value ?? null;
    },

    async write(key, ledgerVersion, day, value, now) {
      await db.transaction(async (tx) => {
        await tx.run('DELETE FROM derived_cache WHERE ledger_version <> ? OR day <> ?', [ledgerVersion, day]);
        await tx.run(
          `INSERT INTO derived_cache (key, ledger_version, day, value, created_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (key) DO UPDATE SET ledger_version = excluded.ledger_version, day = excluded.day,
             value = excluded.value, created_at = excluded.created_at`,
          [key, ledgerVersion, day, value, now],
        );
      });
    },

    async clear() {
      await db.run('DELETE FROM derived_cache');
    },
  };
}
