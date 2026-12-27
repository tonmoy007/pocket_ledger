import type { Migration } from './types';

/** Tables added here: backed up, and each bumps `ledger_version` (D-53). */
export const LEDGER_VERSION_TABLES_015 = ['wallet_transfers'] as const;

/**
 * Migration 015, a running balance per wallet (D-262 to D-266). A wallet is a money place of the
 * Pocket Check (migration 008); no balance is stored, it is always worked out from the last count.
 *
 * - `transactions.money_place_id`: which wallet paid, or got, the money. Null means "Not set", as for
 *   every entry made before this migration.
 * - `iou_entries.money_place_id`: the same for money lent, borrowed or paid back.
 * - `wallet_transfers`: the user's own money moved from one wallet to another. Neither income nor
 *   spending, so it is not a transaction and no total or report reads it.
 */
export const wallets: Migration = {
  version: 15,
  name: 'wallets',
  up: `
ALTER TABLE transactions ADD COLUMN money_place_id TEXT REFERENCES money_places(id) ON DELETE RESTRICT;
CREATE INDEX idx_transactions_money_place ON transactions (money_place_id, transaction_date) WHERE money_place_id IS NOT NULL;

ALTER TABLE iou_entries ADD COLUMN money_place_id TEXT REFERENCES money_places(id) ON DELETE RESTRICT;
CREATE INDEX idx_iou_entries_money_place ON iou_entries (money_place_id) WHERE money_place_id IS NOT NULL;

CREATE TABLE wallet_transfers (
  id TEXT PRIMARY KEY NOT NULL,
  from_place_id TEXT NOT NULL REFERENCES money_places(id) ON DELETE RESTRICT,
  to_place_id TEXT NOT NULL REFERENCES money_places(id) ON DELETE RESTRICT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  transfer_date TEXT NOT NULL CHECK (length(transfer_date) = 10),
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK (from_place_id <> to_place_id)
) STRICT;
CREATE INDEX idx_wallet_transfers_date ON wallet_transfers (transfer_date);
CREATE INDEX idx_wallet_transfers_from ON wallet_transfers (from_place_id);
CREATE INDEX idx_wallet_transfers_to ON wallet_transfers (to_place_id);

${LEDGER_VERSION_TABLES_015.flatMap((table) =>
  (['insert', 'update', 'delete'] as const).map(
    (event) => `CREATE TRIGGER trg_${table}_ledger_${event} AFTER ${event.toUpperCase()} ON ${table}
BEGIN
  UPDATE ledger_state SET ledger_version = ledger_version + 1 WHERE id = 1;
END;`,
  ),
).join('\n')}
`,
};
