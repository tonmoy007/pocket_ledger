import type { Migration } from './types';

/** Tables added here: backed up, and each bumps `ledger_version` (D-53). */
export const LEDGER_VERSION_TABLES_019 = ['shop_joins', 'item_shop_notes', 'shop_notes'] as const;

/**
 * Migration 019, shops with notes (D-305 to D-307). A shop is known by its `merchant_key`.
 *
 * - `shop_joins`: one row per other name of a shop, pointing at the shop it is. Never a chain: a
 *   `shop_key` has no row of its own. Entries, receipts and purchases keep the name they have.
 * - `item_shop_notes`: what the user thinks of one item at one shop. A rating, a line, or both.
 * - `shop_notes`: one line about a shop.
 */
export const shopNotes: Migration = {
  version: 19,
  name: 'shop-notes',
  up: `
CREATE TABLE shop_joins (
  merchant_key TEXT PRIMARY KEY NOT NULL CHECK (length(merchant_key) >= 1),
  shop_key TEXT NOT NULL CHECK (length(shop_key) >= 1),
  shop_name TEXT NOT NULL CHECK (length(trim(shop_name)) BETWEEN 1 AND 120),
  created_at TEXT NOT NULL,
  CHECK (merchant_key <> shop_key)
) STRICT;

CREATE TABLE item_shop_notes (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  shop_key TEXT NOT NULL CHECK (length(shop_key) >= 1),
  rating TEXT CHECK (rating IS NULL OR rating IN ('good', 'ok', 'avoid')),
  note TEXT CHECK (note IS NULL OR length(trim(note)) BETWEEN 1 AND 140),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (item_id, shop_key),
  CHECK (rating IS NOT NULL OR note IS NOT NULL)
) STRICT;

CREATE TABLE shop_notes (
  shop_key TEXT PRIMARY KEY NOT NULL CHECK (length(shop_key) >= 1),
  note TEXT NOT NULL CHECK (length(trim(note)) BETWEEN 1 AND 140),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

${LEDGER_VERSION_TABLES_019.flatMap((table) =>
  (['insert', 'update', 'delete'] as const).map(
    (event) => `CREATE TRIGGER trg_${table}_ledger_${event} AFTER ${event.toUpperCase()} ON ${table}
BEGIN
  UPDATE ledger_state SET ledger_version = ledger_version + 1 WHERE id = 1;
END;`,
  ),
).join('\n')}
`,
};
