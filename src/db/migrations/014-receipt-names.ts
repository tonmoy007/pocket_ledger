import type { Migration } from './types';

/** Tables added here: backed up, and each bumps `ledger_version` (D-53). */
export const LEDGER_VERSION_TABLES_014 = ['receipt_names'] as const;

/**
 * Migration 014, what the user said a printed receipt name is (P5 step 2, D-224):
 *
 * - `receipt_names`: one row per printed name, normalised with `lineKey`. `item_id` is the item it
 *   is, or null when the user said it is not an item to follow, so it is never asked about again.
 *   Kept apart from `item_names`: a printed name is not something to show or type.
 */
export const receiptNames: Migration = {
  version: 14,
  name: 'receipt-names',
  up: `
CREATE TABLE receipt_names (
  name_key TEXT PRIMARY KEY NOT NULL CHECK (length(name_key) BETWEEN 1 AND 120),
  item_id TEXT REFERENCES items(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_receipt_names_item ON receipt_names (item_id) WHERE item_id IS NOT NULL;

${LEDGER_VERSION_TABLES_014.flatMap((table) =>
  (['insert', 'update', 'delete'] as const).map(
    (event) => `CREATE TRIGGER trg_${table}_ledger_${event} AFTER ${event.toUpperCase()} ON ${table}
BEGIN
  UPDATE ledger_state SET ledger_version = ledger_version + 1 WHERE id = 1;
END;`,
  ),
).join('\n')}
`,
};
