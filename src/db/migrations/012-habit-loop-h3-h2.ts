import type { Migration } from './types';

/** Tables added here that hold ledger data: backed up, and each bumps `ledger_version` (D-53). */
export const LEDGER_VERSION_TABLES_012 = ['wishes', 'transaction_tags', 'occasions', 'habit_rules', 'story_log'] as const;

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
 * Migration 012, the habit loop's phases H3 and H2 (SRS §23.5, §23.9, M7 then M6, D-148):
 *
 * - `transactions.external_ref_hash`: the SHA-256 of a pasted message's transaction reference,
 *   never the text (Paste-a-Message, SRS §23.5.12). Added as a column, so the table is not rebuilt:
 *   `source = 'paste'` and `sphere` were allowed by migration 005 (D-47).
 * - `iou_entries.transaction_id`: the expense a shop-credit purchase recorded (Baki Khata).
 * - `wishes`: the 48-Ghonta List. A wish is never a transaction (invariant 6).
 * - `transaction_tags`: Worth it? answers, kept apart from `transactions` so tagging never meets an
 *   open edit or an undo.
 * - `occasions`: the bundled occasions the user turned on (dates come from the app's table) and
 *   the user's own; a date the user edits wins. Off until turned on.
 * - `pots.target_minor`, `pots.target_date`: an occasion fund's target (Eid Tohobil) or a Zakat target.
 * - `habit_rules`: Nijer Niyom, one active rule at a time, for 7 days.
 * - `story_log`: the facts each weekly story showed (keys only, no amounts) and the rule picked.
 */
export const habitLoopH3H2: Migration = {
  version: 12,
  name: 'habit-loop-h3-h2',
  up: `
ALTER TABLE transactions ADD COLUMN external_ref_hash TEXT CHECK (external_ref_hash IS NULL OR length(external_ref_hash) = 64);
CREATE INDEX idx_transactions_external_ref ON transactions (external_ref_hash) WHERE external_ref_hash IS NOT NULL;

ALTER TABLE iou_entries ADD COLUMN transaction_id TEXT REFERENCES transactions(id) ON DELETE RESTRICT;
CREATE INDEX idx_iou_entries_party ON iou_entries (party_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_iou_entries_transaction ON iou_entries (transaction_id) WHERE transaction_id IS NOT NULL;

ALTER TABLE pots ADD COLUMN target_minor INTEGER CHECK (target_minor IS NULL OR (target_minor > 0 AND target_minor <= ${MAX}));
ALTER TABLE pots ADD COLUMN target_date TEXT CHECK (target_date IS NULL OR target_date ${DATE_CHECK});

CREATE TABLE wishes (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0 AND amount_minor <= ${MAX}),
  note TEXT CHECK (note IS NULL OR length(note) <= 200),
  added_on TEXT NOT NULL CHECK (added_on ${DATE_CHECK}),
  state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'bought', 'not_now', 'removed')),
  reminded_on TEXT CHECK (reminded_on IS NULL OR reminded_on ${DATE_CHECK}),
  transaction_id TEXT REFERENCES transactions(id) ON DELETE RESTRICT,
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_wishes_state ON wishes (state, added_on);

CREATE TABLE transaction_tags (
  transaction_id TEXT PRIMARY KEY NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  worth_it INTEGER NOT NULL CHECK (worth_it IN (0, 1)),
  tagged_at TEXT NOT NULL
) STRICT;

CREATE TABLE occasions (
  id TEXT PRIMARY KEY NOT NULL,
  bundled_key TEXT UNIQUE CHECK (bundled_key IS NULL OR length(bundled_key) BETWEEN 1 AND 40),
  name TEXT CHECK (name IS NULL OR length(name) BETWEEN 1 AND 40),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  date_override TEXT CHECK (date_override IS NULL OR date_override ${DATE_CHECK}),
  repeats_yearly INTEGER NOT NULL DEFAULT 1 CHECK (repeats_yearly IN (0, 1)),
  pot_id TEXT REFERENCES pots(id) ON DELETE RESTRICT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((bundled_key IS NULL) <> (name IS NULL)),
  CHECK (bundled_key IS NOT NULL OR date_override IS NOT NULL)
) STRICT;

CREATE TABLE habit_rules (
  id TEXT PRIMARY KEY NOT NULL,
  rule_type TEXT NOT NULL CHECK (rule_type IN ('per_purchase_cap', 'daily_cap', 'weekly_cap', 'no_spend_day')),
  category_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  merchant_key TEXT CHECK (merchant_key IS NULL OR length(merchant_key) BETWEEN 1 AND 120),
  merchant TEXT CHECK (merchant IS NULL OR length(merchant) BETWEEN 1 AND 120),
  cap_minor INTEGER CHECK (cap_minor IS NULL OR (cap_minor > 0 AND cap_minor <= ${MAX})),
  starts_on TEXT NOT NULL CHECK (starts_on ${DATE_CHECK}),
  ends_on TEXT NOT NULL CHECK (ends_on ${DATE_CHECK}),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'kept', 'changed', 'dropped', 'ended')),
  previous_id TEXT REFERENCES habit_rules(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((category_id IS NULL) <> (merchant_key IS NULL)),
  CHECK ((rule_type = 'no_spend_day') = (cap_minor IS NULL)),
  CHECK (ends_on >= starts_on)
) STRICT;
CREATE UNIQUE INDEX idx_habit_rules_one_active ON habit_rules (status) WHERE status = 'active';

CREATE TABLE story_log (
  id TEXT PRIMARY KEY NOT NULL,
  week_from TEXT NOT NULL UNIQUE CHECK (week_from ${DATE_CHECK}),
  fact_keys TEXT NOT NULL CHECK (json_valid(fact_keys) AND length(fact_keys) <= 2000),
  rule_id TEXT REFERENCES habit_rules(id) ON DELETE RESTRICT,
  shown_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

${LEDGER_VERSION_TABLES_012.map(bumpTriggers).join('\n')}
`,
};
