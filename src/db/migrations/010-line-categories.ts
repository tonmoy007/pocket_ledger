import type { Migration } from './types';

/** Tables written or rebuilt here: backed up, and each bumps `ledger_version` (D-53). */
export const LEDGER_VERSION_TABLES_010 = ['category_groups', 'item_aliases', 'merchant_aliases', 'budgets', 'budget_alerts'] as const;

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

const MAX = 99_999_999_999;
const DATE_CHECK = "GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'";
/** Seeded at a fixed instant so the migration stays static DDL/DML. */
const SEEDED_AT = '2026-12-10T00:00:00.000Z';

/**
 * Migration 010, line categories, parent groups and limits (M3b part 2 and M4b budgets, SRS §6.6,
 * §8.9; D-103 to D-108, D-113, D-119, D-141, D-142):
 *
 * - `category_groups`: the seven owner-approved expense groups and Earnings, and
 *   `categories.group_id`. Every existing category gets its group; a custom one goes to Earnings
 *   when it is income-only, else to Other. Household, Personal care and Eating out are seeded by
 *   `seedDefaultCategories` with their group (D-104).
 * - `receipt_items.item_kind`, `category_source` and `category_band`: what a line was taken as,
 *   which layer said so and whether it was sure (D-105, D-106). Older lines have none.
 * - `item_aliases`: a normalised line name the user placed, with its category and kind and a use
 *   count (D-108). `item_id` stays null until Bazaar Memory (H4) adds `items` (D-141).
 * - `merchant_aliases`: a BIN / VAT number, phone or printed name the user confirmed for a shop
 *   (D-119).
 * - `budgets` is rebuilt for limits (D-142): created empty in migration 001, never written and
 *   referenced by nothing, so there is no data to carry. A limit is on exactly one category or one
 *   group, per month or week, with the alert levels the user turned on. `budget_alerts` records
 *   which level already fired in which period, and whether its card was put away.
 *
 * Every table here is backed up and bumps `ledger_version`.
 */
export const lineCategories: Migration = {
  version: 10,
  name: 'line-categories',
  up: `
CREATE TABLE category_groups (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  icon TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;

INSERT INTO category_groups (id, name, icon, is_default, sort_order, created_at, updated_at) VALUES
  ('grp_food', 'Food & bazaar', 'basket', 1, 1, '${SEEDED_AT}', '${SEEDED_AT}'),
  ('grp_home', 'Home & bills', 'home', 1, 2, '${SEEDED_AT}', '${SEEDED_AT}'),
  ('grp_health', 'Health & care', 'heart', 1, 3, '${SEEDED_AT}', '${SEEDED_AT}'),
  ('grp_move', 'Getting around', 'bus', 1, 4, '${SEEDED_AT}', '${SEEDED_AT}'),
  ('grp_family', 'Family & learning', 'account-group', 1, 5, '${SEEDED_AT}', '${SEEDED_AT}'),
  ('grp_life', 'Lifestyle', 'shopping', 1, 6, '${SEEDED_AT}', '${SEEDED_AT}'),
  ('grp_other', 'Other', 'dots-horizontal-circle', 1, 7, '${SEEDED_AT}', '${SEEDED_AT}'),
  ('grp_earnings', 'Earnings', 'cash', 1, 8, '${SEEDED_AT}', '${SEEDED_AT}');

ALTER TABLE categories ADD COLUMN group_id TEXT REFERENCES category_groups(id) ON DELETE RESTRICT;
UPDATE categories SET group_id = CASE id
  WHEN 'cat_food' THEN 'grp_food'
  WHEN 'cat_groceries' THEN 'grp_food'
  WHEN 'cat_transportation' THEN 'grp_move'
  WHEN 'cat_shopping' THEN 'grp_life'
  WHEN 'cat_housing' THEN 'grp_home'
  WHEN 'cat_utilities' THEN 'grp_home'
  WHEN 'cat_healthcare' THEN 'grp_health'
  WHEN 'cat_education' THEN 'grp_family'
  WHEN 'cat_entertainment' THEN 'grp_life'
  WHEN 'cat_family' THEN 'grp_family'
  WHEN 'cat_salary' THEN 'grp_earnings'
  WHEN 'cat_freelance' THEN 'grp_earnings'
  WHEN 'cat_other' THEN 'grp_other'
  WHEN 'cat_untracked' THEN 'grp_other'
  ELSE CASE WHEN type = 'income' THEN 'grp_earnings' ELSE 'grp_other' END
END;
CREATE INDEX idx_categories_group ON categories (group_id);

ALTER TABLE receipt_items ADD COLUMN item_kind TEXT CHECK (item_kind IS NULL OR length(item_kind) BETWEEN 1 AND 40);
ALTER TABLE receipt_items ADD COLUMN category_source TEXT
  CHECK (category_source IS NULL OR category_source IN ('memory', 'list', 'shop', 'learned', 'model', 'user', 'fallback'));
ALTER TABLE receipt_items ADD COLUMN category_band TEXT CHECK (category_band IS NULL OR category_band IN ('sure', 'unsure'));

CREATE TABLE item_aliases (
  id TEXT PRIMARY KEY NOT NULL,
  alias_key TEXT NOT NULL CHECK (length(alias_key) BETWEEN 1 AND 120),
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  item_kind TEXT CHECK (item_kind IS NULL OR length(item_kind) BETWEEN 1 AND 40),
  use_count INTEGER NOT NULL DEFAULT 1 CHECK (use_count >= 1),
  item_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;
CREATE UNIQUE INDEX idx_item_aliases_live_key ON item_aliases (alias_key) WHERE deleted_at IS NULL;

CREATE TABLE merchant_aliases (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('bin', 'phone', 'name')),
  value TEXT NOT NULL CHECK (length(value) BETWEEN 1 AND 120),
  merchant TEXT NOT NULL CHECK (length(trim(merchant)) BETWEEN 1 AND 120),
  merchant_key TEXT,
  use_count INTEGER NOT NULL DEFAULT 1 CHECK (use_count >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;
CREATE UNIQUE INDEX idx_merchant_aliases_live ON merchant_aliases (kind, value) WHERE deleted_at IS NULL;

DROP TABLE budgets;
CREATE TABLE budgets (
  id TEXT PRIMARY KEY NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('category', 'group')),
  category_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  group_id TEXT REFERENCES category_groups(id) ON DELETE RESTRICT,
  period TEXT NOT NULL CHECK (period IN ('week', 'month')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 1 AND ${MAX}),
  alert_half INTEGER NOT NULL DEFAULT 0 CHECK (alert_half IN (0, 1)),
  alert_close INTEGER NOT NULL DEFAULT 1 CHECK (alert_close IN (0, 1)),
  alert_reached INTEGER NOT NULL DEFAULT 1 CHECK (alert_reached IN (0, 1)),
  alert_pace INTEGER NOT NULL DEFAULT 1 CHECK (alert_pace IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK ((scope = 'category' AND category_id IS NOT NULL AND group_id IS NULL)
      OR (scope = 'group' AND group_id IS NOT NULL AND category_id IS NULL))
) STRICT;
CREATE UNIQUE INDEX idx_budgets_live_target ON budgets (scope, COALESCE(category_id, group_id), period) WHERE deleted_at IS NULL;

CREATE TABLE budget_alerts (
  id TEXT PRIMARY KEY NOT NULL,
  budget_id TEXT NOT NULL REFERENCES budgets(id) ON DELETE RESTRICT,
  period_from TEXT NOT NULL CHECK (period_from ${DATE_CHECK}),
  level TEXT NOT NULL CHECK (level IN ('half', 'close', 'reached', 'pace')),
  fired_at TEXT NOT NULL,
  put_away_at TEXT,
  UNIQUE (budget_id, period_from, level)
) STRICT;

${LEDGER_VERSION_TABLES_010.map(bumpTriggers).join('\n')}
`,
};
