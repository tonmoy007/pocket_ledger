import type { Migration } from './types';

const MAX = 99_999_999_999;

/**
 * Migration 009, receipts and entries many to many (M3b, D-91, D-100):
 *
 * - `transaction_receipts`: one row per link between an expense and a receipt. `amount_minor` is
 *   the part of the receipt this entry covers; null means "the whole receipt" and is allowed only
 *   while the receipt has one live link (checked in code, D-91). Soft delete keeps undo possible;
 *   one live link per pair. Totals never read this table: money comes from entries only (D-93).
 * - Every receipt entry gets its link here, so reads of an entry's receipts go only through links.
 *   A deleted receipt entry gets a deleted link with the same `deleted_at`, so undoing that delete
 *   brings the link back with it. `transactions.receipt_id` and its CHECK stay as they are and now
 *   mean only "made by scanning this receipt".
 * - `receipt_items.source_part` and `source_box`: where a line was read, as the photo number
 *   (1 = top) and a JSON box in fractions of that photo, for the stitched copy (D-100). Older
 *   receipts have neither.
 *
 * The new table is backed up (D-99) and bumps `ledger_version` (D-53).
 */
export const receiptLinks: Migration = {
  version: 9,
  name: 'receipt-links',
  up: `
CREATE TABLE transaction_receipts (
  id TEXT PRIMARY KEY NOT NULL,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  receipt_id TEXT NOT NULL REFERENCES receipts(id) ON DELETE RESTRICT,
  amount_minor INTEGER CHECK (amount_minor IS NULL OR amount_minor BETWEEN 1 AND ${MAX}),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;
CREATE UNIQUE INDEX idx_transaction_receipts_live_pair ON transaction_receipts (transaction_id, receipt_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_transaction_receipts_receipt ON transaction_receipts (receipt_id, transaction_id);

INSERT INTO transaction_receipts (id, transaction_id, receipt_id, amount_minor, created_at, updated_at, deleted_at)
SELECT 'trl_' || id, id, receipt_id, NULL, created_at, updated_at, deleted_at
  FROM transactions WHERE receipt_id IS NOT NULL;

ALTER TABLE receipt_items ADD COLUMN source_part INTEGER CHECK (source_part IS NULL OR source_part BETWEEN 1 AND 8);
ALTER TABLE receipt_items ADD COLUMN source_box TEXT CHECK (source_box IS NULL OR json_valid(source_box));

CREATE TRIGGER trg_transaction_receipts_ledger_insert AFTER INSERT ON transaction_receipts
BEGIN
  UPDATE ledger_state SET ledger_version = ledger_version + 1 WHERE id = 1;
END;
CREATE TRIGGER trg_transaction_receipts_ledger_update AFTER UPDATE ON transaction_receipts
BEGIN
  UPDATE ledger_state SET ledger_version = ledger_version + 1 WHERE id = 1;
END;
CREATE TRIGGER trg_transaction_receipts_ledger_delete AFTER DELETE ON transaction_receipts
BEGIN
  UPDATE ledger_state SET ledger_version = ledger_version + 1 WHERE id = 1;
END;
`,
};
