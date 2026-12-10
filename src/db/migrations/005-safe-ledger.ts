import type { Migration } from './types';

/**
 * Tables whose writes change what the ledger shows. Every insert, update and delete on them bumps
 * `ledger_state.ledger_version` in the same transaction (D-53), through the triggers below, so no
 * write path can forget it. A table added later that holds ledger data gets the same three triggers
 * (`tests/integration/backup-coverage.test.ts` checks this).
 */
export const LEDGER_VERSION_TABLES_005 = [
  'budgets',
  'categories',
  'insight_dismissals',
  'receipt_images',
  'receipt_items',
  'receipts',
  'recurring_expenses',
  'settings',
  'transactions',
] as const;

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
 * Migration 005, the one-time widening of the schema for every later phase (SRS §17 M1 v1.5, D-47):
 *
 * - `transactions` is rebuilt once with every planned `source` value and a `sphere` column
 *   (household or business, used from H3). `rowid` order is kept: undo relies on it.
 * - `action_logs` is rebuilt without its entity-type CHECK (Zod guards it in code) and gains
 *   `group_id`, so a multi-row action is undone as a whole (D-48).
 * - `categories.spend_class` (D-52): Housing, Utilities, Healthcare, Education and Family are
 *   seeded essential, every other category neutral.
 * - `ledger_state.ledger_version` (D-53), bumped by triggers on every ledger write.
 *
 * Nothing references `transactions` or `action_logs` by foreign key yet, so both can be dropped
 * and renamed inside the migration's transaction with foreign keys on.
 */
export const safeLedger: Migration = {
  version: 5,
  name: 'safe-ledger',
  up: `
CREATE TABLE transactions_new (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'BDT' CHECK (length(currency) = 3),
  category_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  merchant TEXT,
  description TEXT,
  notes TEXT,
  transaction_date TEXT NOT NULL CHECK (transaction_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  source TEXT NOT NULL CHECK (source IN ('manual', 'voice', 'receipt', 'reconcile', 'recurring', 'paste')),
  receipt_id TEXT REFERENCES receipts(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  merchant_key TEXT,
  sphere TEXT NOT NULL DEFAULT 'household' CHECK (sphere IN ('household', 'business')),
  CHECK ((source = 'receipt') = (receipt_id IS NOT NULL))
) STRICT;

INSERT INTO transactions_new (
  rowid, id, type, amount_minor, currency, category_id, merchant, description, notes, transaction_date,
  source, receipt_id, created_at, updated_at, deleted_at, merchant_key
)
SELECT
  rowid, id, type, amount_minor, currency, category_id, merchant, description, notes, transaction_date,
  source, receipt_id, created_at, updated_at, deleted_at, merchant_key
FROM transactions ORDER BY rowid;

DROP TABLE transactions;
ALTER TABLE transactions_new RENAME TO transactions;

CREATE INDEX idx_transactions_date ON transactions (transaction_date);
CREATE INDEX idx_transactions_category ON transactions (category_id);
CREATE INDEX idx_transactions_merchant ON transactions (merchant);
CREATE INDEX idx_transactions_deleted ON transactions (deleted_at);
CREATE INDEX idx_transactions_receipt ON transactions (receipt_id);
CREATE INDEX idx_transactions_merchant_key ON transactions (merchant_key);

CREATE TABLE action_logs_new (
  id TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL CHECK (length(entity_type) > 0),
  entity_id TEXT NOT NULL,
  action_type TEXT NOT NULL CHECK (action_type IN ('create', 'update', 'delete', 'restore')),
  previous_data TEXT,
  new_data TEXT,
  created_at TEXT NOT NULL,
  undone_at TEXT,
  group_id TEXT CHECK (group_id IS NULL OR length(group_id) > 0)
) STRICT;

INSERT INTO action_logs_new (rowid, id, entity_type, entity_id, action_type, previous_data, new_data, created_at, undone_at)
SELECT rowid, id, entity_type, entity_id, action_type, previous_data, new_data, created_at, undone_at
FROM action_logs ORDER BY rowid;

DROP TABLE action_logs;
ALTER TABLE action_logs_new RENAME TO action_logs;

CREATE INDEX idx_action_logs_entity ON action_logs (entity_type, entity_id);
CREATE INDEX idx_action_logs_created ON action_logs (created_at);
CREATE INDEX idx_action_logs_group ON action_logs (group_id) WHERE group_id IS NOT NULL;

ALTER TABLE categories ADD COLUMN spend_class TEXT NOT NULL DEFAULT 'neutral'
  CHECK (spend_class IN ('essential', 'discretionary', 'neutral'));
UPDATE categories SET spend_class = 'essential'
  WHERE id IN ('cat_housing', 'cat_utilities', 'cat_healthcare', 'cat_education', 'cat_family');

CREATE TABLE ledger_state (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
  ledger_version INTEGER NOT NULL CHECK (ledger_version >= 0)
) STRICT;
INSERT INTO ledger_state (id, ledger_version) VALUES (1, 0);

${LEDGER_VERSION_TABLES_005.map(bumpTriggers).join('\n')}
`,
};
