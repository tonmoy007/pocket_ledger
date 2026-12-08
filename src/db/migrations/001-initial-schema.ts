import type { Migration } from './types';

/**
 * Initial schema. All tables are STRICT so SQLite rejects values of the wrong type
 * (for example a REAL written into an `*_minor` money column).
 * Money columns are integer minor units (poisha). Dates are `YYYY-MM-DD` local
 * calendar dates; `*_at` columns are UTC ISO-8601 timestamps.
 */
export const initialSchema: Migration = {
  version: 1,
  name: 'initial-schema',
  up: `
CREATE TABLE categories (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  icon TEXT NOT NULL,
  color TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'both')),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;

CREATE TABLE receipts (
  id TEXT PRIMARY KEY NOT NULL,
  merchant TEXT,
  receipt_date TEXT CHECK (receipt_date IS NULL OR receipt_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  subtotal_minor INTEGER,
  tax_minor INTEGER CHECK (tax_minor IS NULL OR tax_minor >= 0),
  discount_minor INTEGER CHECK (discount_minor IS NULL OR discount_minor >= 0),
  total_minor INTEGER CHECK (total_minor IS NULL OR total_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'BDT' CHECK (length(currency) = 3),
  image_path TEXT,
  raw_ocr_text TEXT,
  ocr_status TEXT NOT NULL CHECK (ocr_status IN ('pending', 'completed', 'failed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;

CREATE TABLE receipt_items (
  id TEXT PRIMARY KEY NOT NULL,
  receipt_id TEXT NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL CHECK (line_no >= 0),
  name TEXT NOT NULL,
  quantity REAL CHECK (quantity IS NULL OR quantity > 0),
  unit_price_minor INTEGER CHECK (unit_price_minor IS NULL OR unit_price_minor >= 0),
  total_minor INTEGER NOT NULL,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE (receipt_id, line_no)
) STRICT;

CREATE TABLE transactions (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'BDT' CHECK (length(currency) = 3),
  category_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  merchant TEXT,
  description TEXT,
  notes TEXT,
  transaction_date TEXT NOT NULL CHECK (transaction_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  source TEXT NOT NULL CHECK (source IN ('manual', 'voice', 'receipt')),
  receipt_id TEXT REFERENCES receipts(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK ((source = 'receipt') = (receipt_id IS NOT NULL))
) STRICT;

CREATE TABLE action_logs (
  id TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('transaction', 'receipt', 'category', 'budget', 'recurring_expense')),
  entity_id TEXT NOT NULL,
  action_type TEXT NOT NULL CHECK (action_type IN ('create', 'update', 'delete', 'restore')),
  previous_data TEXT,
  new_data TEXT,
  created_at TEXT NOT NULL,
  undone_at TEXT
) STRICT;

CREATE TABLE settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE budgets (
  id TEXT PRIMARY KEY NOT NULL,
  category_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  period TEXT NOT NULL CHECK (period IN ('weekly', 'monthly')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'BDT' CHECK (length(currency) = 3),
  start_date TEXT NOT NULL CHECK (start_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  end_date TEXT CHECK (end_date IS NULL OR end_date >= start_date),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;

CREATE TABLE recurring_expenses (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  type TEXT NOT NULL DEFAULT 'expense' CHECK (type IN ('income', 'expense')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'BDT' CHECK (length(currency) = 3),
  category_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  merchant TEXT,
  frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'quarterly', 'yearly', 'custom')),
  interval_days INTEGER CHECK (
    (frequency = 'custom' AND interval_days IS NOT NULL AND interval_days > 0)
    OR (frequency <> 'custom' AND interval_days IS NULL)
  ),
  start_date TEXT NOT NULL CHECK (start_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  next_due_date TEXT NOT NULL CHECK (next_due_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  last_paid_date TEXT,
  origin TEXT NOT NULL CHECK (origin IN ('manual', 'detected')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;

CREATE TABLE insight_dismissals (
  id TEXT PRIMARY KEY NOT NULL,
  insight_key TEXT NOT NULL UNIQUE,
  dismissed_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_transactions_date ON transactions (transaction_date);
CREATE INDEX idx_transactions_category ON transactions (category_id);
CREATE INDEX idx_transactions_merchant ON transactions (merchant);
CREATE INDEX idx_transactions_deleted ON transactions (deleted_at);
CREATE INDEX idx_transactions_receipt ON transactions (receipt_id);
CREATE INDEX idx_receipt_items_receipt ON receipt_items (receipt_id);
CREATE INDEX idx_receipt_items_category ON receipt_items (category_id);
CREATE INDEX idx_action_logs_entity ON action_logs (entity_type, entity_id);
CREATE INDEX idx_action_logs_created ON action_logs (created_at);
CREATE INDEX idx_budgets_category ON budgets (category_id);
CREATE INDEX idx_recurring_category ON recurring_expenses (category_id);
CREATE INDEX idx_recurring_next_due ON recurring_expenses (next_due_date);
`,
};
