import type { Migration } from './types';

/** Tables added here: backed up, and each bumps `ledger_version` (D-53). */
export const LEDGER_VERSION_TABLES_020 = ['shop_questions'] as const;

/**
 * Migration 020, "How were these?" (D-311): the items it has asked about at a shop, answered or
 * skipped, so none is asked twice. `bought_on` is the day of the shopping it was about.
 */
export const shopQuestions: Migration = {
  version: 20,
  name: 'shop-questions',
  up: `
CREATE TABLE shop_questions (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  shop_key TEXT NOT NULL CHECK (length(shop_key) >= 1),
  bought_on TEXT NOT NULL CHECK (bought_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at TEXT NOT NULL,
  PRIMARY KEY (item_id, shop_key)
) STRICT;

${LEDGER_VERSION_TABLES_020.flatMap((table) =>
  (['insert', 'update', 'delete'] as const).map(
    (event) => `CREATE TRIGGER trg_${table}_ledger_${event} AFTER ${event.toUpperCase()} ON ${table}
BEGIN
  UPDATE ledger_state SET ledger_version = ledger_version + 1 WHERE id = 1;
END;`,
  ),
).join('\n')}
`,
};
