import type { Migration } from './types';

/**
 * Migration 006 (session 2, D-53, D-75):
 *
 * - `derived_cache`: figures computed from the ledger (Home, reports), stored with the
 *   `ledger_version` and the local day they were computed for. A read only uses a row whose version
 *   and day are current, so any write or a new day makes it stale at once; stale rows are deleted the
 *   next time a figure is stored. Computed on demand, never on a timer. Not in backups (D-54).
 * - Two indexes so the Home and report queries search an index instead of reading `transactions`
 *   row by row (D-61): `idx_transactions_totals` covers every column the totals read and replaces
 *   the plain date index; `idx_transactions_live_order` (live rows only) matches the list order, so
 *   a page needs no sort. `idx_transactions_deleted` is dropped: it matches nearly every row, yet
 *   SQLite without statistics (phones never run ANALYZE) chose it over the others.
 */
export const derivedCache: Migration = {
  version: 6,
  name: 'derived-cache',
  up: `
CREATE TABLE derived_cache (
  key TEXT PRIMARY KEY NOT NULL,
  ledger_version INTEGER NOT NULL CHECK (ledger_version >= 0),
  day TEXT NOT NULL,
  value TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

-- Covers every column the totals read (deleted_at included, so SQLite can use it without the
-- table). It starts with transaction_date, so it replaces the plain date index.
DROP INDEX idx_transactions_date;
CREATE INDEX idx_transactions_totals
  ON transactions (transaction_date, deleted_at, type, category_id, amount_minor);

-- Almost every row is live, so an index on deleted_at alone matches nearly the whole table; without
-- statistics (phones never run ANALYZE) SQLite still prefers it and reads every row through it.
DROP INDEX idx_transactions_deleted;

CREATE INDEX idx_transactions_live_order
  ON transactions (transaction_date DESC, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;
`,
};
