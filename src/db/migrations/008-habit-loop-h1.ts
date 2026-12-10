import type { Migration } from './types';

/** Tables added here that hold ledger data: backed up, and each bumps `ledger_version` (D-53). */
export const LEDGER_VERSION_TABLES_008 = [
  'money_places',
  'pocket_checks',
  'balance_snapshots',
  'reconcile_links',
  'parties',
  'iou_entries',
  'pots',
  'pot_allocations',
  'pot_links',
  'loop_card_state',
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

const DATE_CHECK = "GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'";
const MAX = 99_999_999_999;

/**
 * Migration 008, the habit loop's first phase (SRS §23.3, §23.9, M5):
 *
 * - `money_places`: where money is held (cash, bKash, Nagad, bank, other). Not an account ledger.
 * - `pocket_checks` + `balance_snapshots`: one count (as of a local date, counted at a UTC time)
 *   with the amount counted in each place. The first live count is the baseline.
 * - `reconcile_links`: the entries a count created (`source = reconcile`). They belong to that
 *   count and never count as entries after it (SRS §23.3).
 * - `parties` + `iou_entries`: people and shops, and money lent, borrowed, on shop credit or
 *   repaid. Planned for H3, created now because Pocket Check's "Lent / gave on credit" chip
 *   needs them from H1 (SRS §23.5.2); every planned kind is allowed now so the CHECK list is never
 *   widened later (D-47, D-86).
 * - `pots`, `pot_allocations` (one amount per income and pot), `pot_links` (a category or a bill
 *   counts against one pot at most).
 * - `loop_card_state`: a Home card dismissed for a day or for one income (SRS §23.6).
 *
 * Every table is backed up and bumps `ledger_version`.
 */
export const habitLoopH1: Migration = {
  version: 8,
  name: 'habit-loop-h1',
  up: `
CREATE TABLE money_places (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  kind TEXT NOT NULL CHECK (kind IN ('cash', 'bkash', 'nagad', 'bank', 'other')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE pocket_checks (
  id TEXT PRIMARY KEY NOT NULL,
  as_of_date TEXT NOT NULL CHECK (as_of_date ${DATE_CHECK}),
  counted_at TEXT NOT NULL,
  total_minor INTEGER NOT NULL CHECK (total_minor BETWEEN -${MAX} AND ${MAX}),
  expected_minor INTEGER CHECK (expected_minor IS NULL OR expected_minor BETWEEN -${MAX} AND ${MAX}),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_pocket_checks_live ON pocket_checks (as_of_date, counted_at) WHERE deleted_at IS NULL;

CREATE TABLE balance_snapshots (
  id TEXT PRIMARY KEY NOT NULL,
  check_id TEXT NOT NULL REFERENCES pocket_checks(id) ON DELETE RESTRICT,
  money_place_id TEXT NOT NULL REFERENCES money_places(id) ON DELETE RESTRICT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN -${MAX} AND ${MAX}),
  created_at TEXT NOT NULL,
  UNIQUE (check_id, money_place_id)
) STRICT;

CREATE TABLE reconcile_links (
  transaction_id TEXT PRIMARY KEY NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  check_id TEXT NOT NULL REFERENCES pocket_checks(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_reconcile_links_check ON reconcile_links (check_id);

CREATE TABLE parties (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  name_key TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'person' CHECK (kind IN ('person', 'shop')),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_parties_name_key ON parties (name_key);

CREATE TABLE iou_entries (
  id TEXT PRIMARY KEY NOT NULL,
  party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('lent', 'borrowed', 'shop_credit', 'repaid_to_me', 'repaid_by_me')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0 AND amount_minor <= ${MAX}),
  entry_date TEXT NOT NULL CHECK (entry_date ${DATE_CHECK}),
  check_id TEXT REFERENCES pocket_checks(id) ON DELETE RESTRICT,
  note TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_iou_entries_date ON iou_entries (entry_date) WHERE deleted_at IS NULL;

CREATE TABLE pots (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  kind TEXT NOT NULL CHECK (kind IN ('bills', 'family', 'giving', 'occasion', 'personal', 'custom')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX idx_pots_one_personal ON pots (kind) WHERE kind = 'personal' AND archived_at IS NULL;

CREATE TABLE pot_allocations (
  id TEXT PRIMARY KEY NOT NULL,
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE RESTRICT,
  income_transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0 AND amount_minor <= ${MAX}),
  income_amount_minor INTEGER NOT NULL CHECK (income_amount_minor > 0 AND income_amount_minor <= ${MAX}),
  created_at TEXT NOT NULL,
  UNIQUE (income_transaction_id, pot_id)
) STRICT;

CREATE TABLE pot_links (
  id TEXT PRIMARY KEY NOT NULL,
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE RESTRICT,
  category_id TEXT UNIQUE REFERENCES categories(id) ON DELETE RESTRICT,
  recurring_id TEXT UNIQUE REFERENCES recurring_expenses(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  CHECK ((category_id IS NULL) <> (recurring_id IS NULL))
) STRICT;
CREATE INDEX idx_pot_links_pot ON pot_links (pot_id);

CREATE TABLE loop_card_state (
  card_key TEXT PRIMARY KEY NOT NULL CHECK (length(card_key) BETWEEN 1 AND 120),
  dismissed_on TEXT NOT NULL CHECK (dismissed_on ${DATE_CHECK}),
  created_at TEXT NOT NULL
) STRICT;

${LEDGER_VERSION_TABLES_008.map(bumpTriggers).join('\n')}
`,
};
