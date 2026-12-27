import type { Migration } from './types';

/**
 * The largest item sum and share worked out by category, in poisha. Multiplying the two must fit SQLite's
 * 64-bit integers; a receipt above it counts under the entry's own category.
 */
const MAX_SHARED = 3_000_000_000;

/**
 * Works out the category amounts of some entries again (D-270). `ids` is a subquery giving entry ids.
 *
 * From the inside out, per receipt that only this entry holds:
 * 1. item lines summed by category (`p` positive lines, `s` all lines); a line without a category, or
 *    with one still to check, counts under the entry's category;
 * 2. `net`: what the lines come to after discount and rounding, with VAT added only when that is nearer
 *    to the printed total, because many shops print prices with VAT inside;
 * 3. `t`: the money to share out, never more than the receipt covers or the entry spent;
 * 4. each category's part of `t` by size, rounded down, and the units left over given to the largest
 *    remainders, so the parts add up to `t` exactly. The unit is one poisha, or a whole taka (yen) when
 *    the lines and the amounts are all whole, so whole prices never turn into fractions.
 *
 * Money no line explains goes to the entry's category last, so the rows of an entry always add up to its
 * amount. An entry with no usable receipt has no rows and counts whole under its category.
 */
function refresh(ids: string): string {
  return `
  DELETE FROM entry_categories WHERE transaction_id IN (${ids});
  INSERT INTO entry_categories (transaction_id, category_id, amount_minor)
  SELECT entry_id, category_id, SUM(part) FROM (
    SELECT entry_id, category_id, entry_minor, part, SUM(part) OVER (PARTITION BY entry_id) AS used FROM (
      SELECT entry_id, category_id, entry_minor,
             unit * (low + (ROW_NUMBER() OVER (PARTITION BY link_id ORDER BY rest DESC, p DESC, category_id) <= t - SUM(low) OVER (PARTITION BY link_id))) AS part
        FROM (
        SELECT entry_id, link_id, category_id, entry_minor, unit, p, t / unit AS t,
               p * (t / unit) / all_p AS low, p * (t / unit) % all_p AS rest FROM (
          SELECT *, CASE WHEN whole = 1 AND t % 100 = 0 AND entry_minor % 100 = 0 THEN 100 ELSE 1 END AS unit FROM (
          SELECT *, MIN(net, covered, entry_minor) AS t FROM (
            SELECT *, CASE WHEN ABS(before_tax + tax - total) < ABS(before_tax - total) THEN before_tax + tax ELSE before_tax END AS net FROM (
              SELECT entry_id, link_id, category_id, entry_minor, total, covered, tax, p,
                     MIN(whole) OVER (PARTITION BY link_id) AS whole,
                     SUM(p) OVER (PARTITION BY link_id) AS all_p,
                     SUM(s) OVER (PARTITION BY link_id) + adjust AS before_tax
                FROM (
                SELECT t.id AS entry_id, l.id AS link_id, t.amount_minor AS entry_minor, r.total_minor AS total,
                       COALESCE(l.amount_minor, r.total_minor) AS covered,
                       COALESCE(r.tax_minor, 0) AS tax,
                       COALESCE(r.rounding_minor, 0) - COALESCE(r.discount_minor, 0) AS adjust,
                       CASE WHEN i.category_id IS NULL OR i.category_band IS 'unsure' THEN t.category_id ELSE i.category_id END AS category_id,
                       SUM(MAX(i.total_minor, 0)) AS p, SUM(i.total_minor) AS s,
                       MIN(i.total_minor % 100 = 0) AS whole
                  FROM transactions t
                  JOIN transaction_receipts l ON l.transaction_id = t.id AND l.deleted_at IS NULL
                  JOIN receipts r ON r.id = l.receipt_id AND r.deleted_at IS NULL AND r.total_minor > 0
                  JOIN receipt_items i ON i.receipt_id = r.id
                 WHERE t.id IN (${ids})
                   AND t.type = 'expense' AND t.source <> 'reconcile' AND t.category_id IS NOT NULL AND t.one_category = 0
                   AND NOT EXISTS (SELECT 1 FROM transaction_receipts o
                                    WHERE o.receipt_id = l.receipt_id AND o.transaction_id <> t.id AND o.deleted_at IS NULL)
                 GROUP BY l.id, 8
              )
            )
          )
          WHERE net > 0 AND net <= 2 * total AND all_p BETWEEN 1 AND ${MAX_SHARED}
          )
        )
        WHERE t <= ${MAX_SHARED}
      )
    )
  )
  WHERE used <= entry_minor AND part > 0
  GROUP BY entry_id, category_id;
  INSERT INTO entry_categories (transaction_id, category_id, amount_minor)
  SELECT t.id, t.category_id, t.amount_minor - (SELECT SUM(e.amount_minor) FROM entry_categories e WHERE e.transaction_id = t.id)
    FROM transactions t
   WHERE t.id IN (${ids})
     AND t.amount_minor > (SELECT SUM(e.amount_minor) FROM entry_categories e WHERE e.transaction_id = t.id)
  ON CONFLICT (transaction_id, category_id) DO UPDATE SET amount_minor = amount_minor + excluded.amount_minor;`;
}

/** Entries that hold, or held, a receipt: a link that goes leaves the others to be worked out again. */
const holders = (receiptId: string) => `SELECT transaction_id FROM transaction_receipts WHERE receipt_id = ${receiptId}`;

function trigger(name: string, on: string, when: string | null, ids: string): string {
  return `CREATE TRIGGER trg_entry_categories_${name} AFTER ${on}${when === null ? '' : `\nWHEN ${when}`}
BEGIN${refresh(ids)}
END;`;
}

const changed = (columns: readonly string[]) => columns.map((column) => `OLD.${column} IS NOT NEW.${column}`).join(' OR ');

const ENTRY_COLUMNS = ['type', 'amount_minor', 'category_id', 'source', 'one_category'] as const;
const LINK_COLUMNS = ['transaction_id', 'receipt_id', 'amount_minor', 'deleted_at'] as const;
const RECEIPT_COLUMNS = ['tax_minor', 'discount_minor', 'rounding_minor', 'total_minor', 'deleted_at'] as const;
const ITEM_COLUMNS = ['receipt_id', 'total_minor', 'category_id', 'category_band'] as const;

/**
 * Migration 016, one receipt is one entry and its items are counted by category (D-270):
 *
 * - `entry_categories`: how much of an entry counts under each category. Worked out from the receipt's
 *   lines by the triggers below, so no write path can forget it, and never written by the app. Not in
 *   backups: restoring the entries, links and lines fills it again.
 * - `transactions.one_category`: 1 when the user chose "Count all as one category".
 * - `category_spending`: one row per entry and category. Every figure per category reads it; totals that
 *   have no category keep reading `transactions`.
 *
 * Entries themselves are not rewritten. Receipts saved before this migration are worked out here.
 */
export const itemCategories: Migration = {
  version: 16,
  name: 'item-categories',
  up: `
ALTER TABLE transactions ADD COLUMN one_category INTEGER NOT NULL DEFAULT 0 CHECK (one_category IN (0, 1));

CREATE TABLE entry_categories (
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  PRIMARY KEY (transaction_id, category_id)
) STRICT;
CREATE INDEX idx_entry_categories_category ON entry_categories (category_id);

-- Figures stored before this were counted by entry.
DELETE FROM derived_cache;

-- The id joins the parts, so it is covered too and the totals still read only the index.
DROP INDEX idx_transactions_totals;
CREATE INDEX idx_transactions_totals
  ON transactions (transaction_date, deleted_at, type, category_id, amount_minor, id);

CREATE VIEW category_spending AS
SELECT t.id AS transaction_id,
       COALESCE(e.category_id, t.category_id) AS category_id,
       COALESCE(e.amount_minor, t.amount_minor) AS amount_minor,
       t.type, t.source, t.sphere, t.transaction_date, t.created_at, t.merchant, t.merchant_key, t.money_place_id, t.deleted_at
  FROM transactions t
  LEFT JOIN entry_categories e ON e.transaction_id = t.id;

${refresh('SELECT transaction_id FROM transaction_receipts WHERE deleted_at IS NULL')}

${[
  // An entry is inserted before its links, except when a backup is restored.
  trigger('entry_insert', 'INSERT ON transactions', 'EXISTS (SELECT 1 FROM transaction_receipts WHERE transaction_id = NEW.id AND deleted_at IS NULL)', 'NEW.id'),
  trigger('entry_update', `UPDATE OF ${ENTRY_COLUMNS.join(', ')} ON transactions`, changed(ENTRY_COLUMNS), 'NEW.id'),
  trigger('link_insert', 'INSERT ON transaction_receipts', null, holders('NEW.receipt_id')),
  trigger(
    'link_update',
    `UPDATE OF ${LINK_COLUMNS.join(', ')} ON transaction_receipts`,
    changed(LINK_COLUMNS),
    `${holders('NEW.receipt_id')} UNION ${holders('OLD.receipt_id')} UNION SELECT OLD.transaction_id`,
  ),
  trigger('link_delete', 'DELETE ON transaction_receipts', null, `${holders('OLD.receipt_id')} UNION SELECT OLD.transaction_id`),
  trigger('receipt_insert', 'INSERT ON receipts', `EXISTS (${holders('NEW.id')})`, holders('NEW.id')),
  trigger('receipt_update', `UPDATE OF ${RECEIPT_COLUMNS.join(', ')} ON receipts`, changed(RECEIPT_COLUMNS), holders('NEW.id')),
  trigger('item_insert', 'INSERT ON receipt_items', `EXISTS (${holders('NEW.receipt_id')})`, holders('NEW.receipt_id')),
  trigger(
    'item_update',
    `UPDATE OF ${ITEM_COLUMNS.join(', ')} ON receipt_items`,
    changed(ITEM_COLUMNS),
    `${holders('NEW.receipt_id')} UNION ${holders('OLD.receipt_id')}`,
  ),
  trigger('item_delete', 'DELETE ON receipt_items', `EXISTS (${holders('OLD.receipt_id')})`, holders('OLD.receipt_id')),
].join('\n')}
`,
};
