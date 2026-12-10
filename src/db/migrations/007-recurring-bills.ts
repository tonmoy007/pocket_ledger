import type { Migration } from './types';

function bumpTriggers(table: string): string {
  return (['insert', 'update', 'delete'] as const)
    .map(
      (event) => `CREATE TRIGGER trg_${table}_ledger_${event} AFTER ${event.toUpperCase()} ON ${table}
BEGIN
  UPDATE ledger_state SET ledger_version = ledger_version + 1 WHERE id = 1;
END;`,
    )
    .join('\n');
}

/**
 * Migration 007 (session 3, M4a, D-56):
 *
 * - `recurring_expenses` gains `is_variable` (the amount is only a suggestion: electricity, gas,
 *   top-ups), `remind_days_before` (how early the Home card appears, 0 to 14 days) and `ended_at`
 *   (the user stopped tracking it; the row and its history stay).
 * - `recurring_occurrences`: one row per due date of a bill, unique per bill and date, in state
 *   open, paid, skipped or lapsed. A paid row names its entry, and an entry pays at most one due
 *   date. Rows are written only up to today plus the reminder lead time.
 *
 * `amount_minor` on the bill stays the amount the user set; the usual amount is derived from the
 * paid occurrences. The new table is a ledger table: it is backed up and bumps `ledger_version`.
 */
export const recurringBills: Migration = {
  version: 7,
  name: 'recurring-bills',
  up: `
ALTER TABLE recurring_expenses ADD COLUMN is_variable INTEGER NOT NULL DEFAULT 0 CHECK (is_variable IN (0, 1));
ALTER TABLE recurring_expenses ADD COLUMN remind_days_before INTEGER NOT NULL DEFAULT 3
  CHECK (remind_days_before BETWEEN 0 AND 14);
ALTER TABLE recurring_expenses ADD COLUMN ended_at TEXT;

CREATE TABLE recurring_occurrences (
  id TEXT PRIMARY KEY NOT NULL,
  recurring_id TEXT NOT NULL REFERENCES recurring_expenses(id) ON DELETE RESTRICT,
  due_date TEXT NOT NULL CHECK (due_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  state TEXT NOT NULL CHECK (state IN ('open', 'paid', 'skipped', 'lapsed')),
  transaction_id TEXT REFERENCES transactions(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((state = 'paid') = (transaction_id IS NOT NULL)),
  UNIQUE (recurring_id, due_date)
) STRICT;

CREATE UNIQUE INDEX idx_recurring_occurrences_transaction
  ON recurring_occurrences (transaction_id) WHERE transaction_id IS NOT NULL;
CREATE INDEX idx_recurring_occurrences_open
  ON recurring_occurrences (state, due_date);

${bumpTriggers('recurring_occurrences')}
`,
};
