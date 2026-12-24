import type { Migration } from './types';

/** Tables added here: backed up, and each bumps `ledger_version` (D-53). */
export const LEDGER_VERSION_TABLES_013 = ['items', 'item_names', 'item_images', 'items_kept_apart', 'shopping_items', 'item_purchases'] as const;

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

const DATE_CHECK = "GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'";
const MAX = 99_999_999_999;
const UNITS = "('g', 'kg', 'ml', 'l', 'piece', 'dozen', 'hali', 'pack', 'bunch')";
/** An amount is whole grams, millilitres, pieces, packs or bunches, and always comes with its unit. */
const AMOUNT_COLUMNS = `
  amount_base INTEGER CHECK (amount_base IS NULL OR amount_base BETWEEN 1 AND 100000000),
  unit TEXT CHECK (unit IS NULL OR unit IN ${UNITS})`;
const AMOUNT_CHECK = 'CHECK ((amount_base IS NULL) = (unit IS NULL))';

/**
 * Migration 013, the shopping list and its items (P5, D-216 to D-223):
 *
 * - `items`: one row per thing the user buys ("Eggs"). `builtin_key` names an entry of the bundled
 *   item list, whose names follow the app language; `name` is the user's own name and wins.
 *   `buy_every_days`, `suggest`, `hidden_until` and `skips` belong to suggestions (step 3).
 * - `item_names`: every name an item goes by, normalised. The key is the primary key, so a name
 *   can never belong to two items (D-217). `item_aliases` keeps its own job: the category of a
 *   printed line.
 * - `item_images`: one small photo per item, as base64 JPEG inside the encrypted database, in its
 *   own table so lists never load it by accident (D-219).
 * - `items_kept_apart`: pairs the user said are different, never asked about again.
 * - `shopping_items`: rows of the list. At most one open row per item. A ticked row stays until
 *   the user finishes shopping (`cleared`).
 * - `item_purchases`: when an item was bought. A tick writes one; a receipt line can add one or
 *   join a tick (step 2). One purchase per list row and per receipt line. `paid_minor` is what a
 *   receipt line or the user says was paid; it never feeds a spending total.
 */
export const shoppingList: Migration = {
  version: 13,
  name: 'shopping-list',
  up: `
CREATE TABLE items (
  id TEXT PRIMARY KEY NOT NULL,
  builtin_key TEXT CHECK (builtin_key IS NULL OR length(builtin_key) BETWEEN 1 AND 40),
  name TEXT CHECK (name IS NULL OR length(trim(name)) BETWEEN 1 AND 60),
  icon TEXT CHECK (icon IS NULL OR length(icon) BETWEEN 1 AND 60),
  category_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  item_kind TEXT CHECK (item_kind IS NULL OR length(item_kind) BETWEEN 1 AND 40),
  usual_unit TEXT CHECK (usual_unit IS NULL OR usual_unit IN ${UNITS}),
  buy_every_days INTEGER CHECK (buy_every_days IS NULL OR buy_every_days BETWEEN 1 AND 365),
  suggest INTEGER NOT NULL DEFAULT 1 CHECK (suggest IN (0, 1)),
  hidden_until TEXT CHECK (hidden_until IS NULL OR hidden_until ${DATE_CHECK}),
  skips INTEGER NOT NULL DEFAULT 0 CHECK (skips >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK (builtin_key IS NOT NULL OR name IS NOT NULL)
) STRICT;
CREATE UNIQUE INDEX idx_items_live_builtin ON items (builtin_key) WHERE builtin_key IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE item_names (
  name_key TEXT PRIMARY KEY NOT NULL CHECK (length(name_key) BETWEEN 1 AND 120),
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  label TEXT NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 120),
  source TEXT NOT NULL CHECK (source IN ('builtin', 'typed', 'receipt')),
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_item_names_item ON item_names (item_id);

CREATE TABLE item_images (
  item_id TEXT PRIMARY KEY NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  jpeg_base64 TEXT NOT NULL CHECK (length(jpeg_base64) BETWEEN 1 AND 55000),
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE items_kept_apart (
  item_a TEXT NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  item_b TEXT NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (item_a, item_b),
  CHECK (item_a < item_b)
) STRICT;

CREATE TABLE shopping_items (
  id TEXT PRIMARY KEY NOT NULL,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE RESTRICT,${AMOUNT_COLUMNS},
  brand TEXT CHECK (brand IS NULL OR length(trim(brand)) BETWEEN 1 AND 60),
  expected_minor INTEGER CHECK (expected_minor IS NULL OR expected_minor BETWEEN 1 AND ${MAX}),
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'ticked', 'cleared', 'removed')),
  ticked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ${AMOUNT_CHECK},
  CHECK (state <> 'ticked' OR ticked_at IS NOT NULL)
) STRICT;
CREATE UNIQUE INDEX idx_shopping_items_one_open ON shopping_items (item_id) WHERE state = 'open';
CREATE INDEX idx_shopping_items_state ON shopping_items (state, created_at);

CREATE TABLE item_purchases (
  id TEXT PRIMARY KEY NOT NULL,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  bought_on TEXT NOT NULL CHECK (bought_on ${DATE_CHECK}),${AMOUNT_COLUMNS},
  paid_minor INTEGER CHECK (paid_minor IS NULL OR paid_minor BETWEEN 1 AND ${MAX}),
  merchant TEXT CHECK (merchant IS NULL OR length(trim(merchant)) BETWEEN 1 AND 120),
  merchant_key TEXT,
  source TEXT NOT NULL CHECK (source IN ('tick', 'receipt', 'typed')),
  shopping_item_id TEXT REFERENCES shopping_items(id) ON DELETE RESTRICT,
  receipt_item_id TEXT REFERENCES receipt_items(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ${AMOUNT_CHECK}
) STRICT;
CREATE UNIQUE INDEX idx_item_purchases_row ON item_purchases (shopping_item_id) WHERE shopping_item_id IS NOT NULL;
CREATE UNIQUE INDEX idx_item_purchases_line ON item_purchases (receipt_item_id) WHERE receipt_item_id IS NOT NULL;
CREATE INDEX idx_item_purchases_item ON item_purchases (item_id, bought_on);

${LEDGER_VERSION_TABLES_013.map(bumpTriggers).join('\n')}
`,
};
