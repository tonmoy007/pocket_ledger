import type { CurrencyCode } from '@/domain/money/currency';
import type { Converter } from '@/domain/money/convert';
import { exactAmounts, type ExactAmount, type LedgerParts } from '@/domain/money/convert-ledger';

import { AMOUNT_COLUMN_LIST, CURRENCY_COLUMN_TABLES } from '../amount-columns';
import type { SqlExecutor } from '../sql-executor';

export interface AmountSample {
  readonly amountMinor: number;
  readonly type: 'income' | 'expense';
  readonly label: string | null;
}

export interface CurrencyChangeCounts {
  /** Entries and receipts the user can see (not deleted). */
  readonly entries: number;
  readonly receipts: number;
  readonly bills: number;
  readonly limits: number;
  readonly debts: number;
  readonly wishes: number;
  readonly pocketChecks: number;
}

/** Reads and rewrites for a change of currency (D-207). Writes run inside the caller's transaction. */
export interface CurrencyChangeRepository {
  ledgerVersion(): Promise<number>;
  /** True when no table holds any amount, not even on a deleted row. */
  hasNoAmounts(): Promise<boolean>;
  counts(): Promise<CurrencyChangeCounts>;
  latestEntry(): Promise<AmountSample | null>;
  largestAmount(): Promise<number>;
  countEntriesUpTo(amountMinor: number): Promise<number>;
  /** Entries added, edited or deleted after `since`. */
  countEntriesTouchedSince(since: string): Promise<number>;
  receiptIds(): Promise<string[]>;
  /** Rewrites every amount. `updated_at` stays: nobody edited these rows. */
  convertAmounts(converter: Converter, receiptToleranceMinor: number): Promise<void>;
  setCurrencyColumns(code: CurrencyCode): Promise<void>;
  /** Deletes everything that has an amount; names, categories and other settings stay. */
  eraseAmounts(): Promise<void>;
  /** Undo history, cached figures and unfinished helper runs that still hold or lead to old amounts. */
  forgetHistory(): Promise<void>;
}

/** Children before parents: every reference is ON DELETE RESTRICT. */
const ERASE = [
  'DELETE FROM story_log',
  'DELETE FROM insight_dismissals',
  'DELETE FROM loop_card_state',
  'DELETE FROM transaction_tags',
  'DELETE FROM reconcile_links',
  'DELETE FROM pot_allocations',
  'DELETE FROM wishes',
  'DELETE FROM iou_entries',
  'DELETE FROM wallet_transfers',
  'DELETE FROM balance_snapshots',
  'DELETE FROM pocket_checks',
  'DELETE FROM recurring_occurrences',
  'DELETE FROM pot_links WHERE recurring_id IS NOT NULL',
  'DELETE FROM recurring_expenses',
  'DELETE FROM budget_alerts',
  'DELETE FROM budgets',
  'UPDATE habit_rules SET previous_id = NULL WHERE previous_id IS NOT NULL',
  'DELETE FROM habit_rules WHERE cap_minor IS NOT NULL',
  'UPDATE pots SET target_minor = NULL, target_date = NULL WHERE target_minor IS NOT NULL',
  'DELETE FROM transaction_receipts',
  'DELETE FROM transactions',
  // What a deleted receipt added is hidden while the receipt exists; without it, it must go too.
  `DELETE FROM item_purchases WHERE source = 'receipt' AND receipt_item_id IN
     (SELECT l.id FROM receipt_items l JOIN receipts r ON r.id = l.receipt_id WHERE r.deleted_at IS NOT NULL)`,
  // The shopping list and the days things were bought stay; their prices and receipt lines go.
  'UPDATE shopping_items SET expected_minor = NULL WHERE expected_minor IS NOT NULL',
  'UPDATE item_purchases SET paid_minor = NULL, receipt_item_id = NULL, price_checked = 0 WHERE paid_minor IS NOT NULL OR receipt_item_id IS NOT NULL',
  'DELETE FROM receipt_items',
  'DELETE FROM receipt_images',
  'DELETE FROM receipts',
] as const;

const MAP_TABLE = 'temp.currency_map';

export function createCurrencyChangeRepository(db: SqlExecutor): CurrencyChangeRepository {
  const count = async (sql: string, params: readonly (string | number)[] = []) => (await db.getFirst<{ n: number | null }>(sql, params))?.n ?? 0;

  async function readParts(): Promise<LedgerParts> {
    return {
      receipts: await db.getAll(
        `SELECT id, subtotal_minor AS subtotalMinor, tax_minor AS taxMinor, discount_minor AS discountMinor,
                rounding_minor AS roundingMinor, total_minor AS totalMinor FROM receipts`,
      ),
      receiptItems: await db.getAll('SELECT id, receipt_id AS receiptId, total_minor AS totalMinor FROM receipt_items ORDER BY receipt_id, line_no'),
      links: await db.getAll(
        `SELECT id, transaction_id AS entryId, receipt_id AS receiptId, amount_minor AS amountMinor
           FROM transaction_receipts WHERE deleted_at IS NULL ORDER BY rowid`,
      ),
      entries: await db.getAll(
        `SELECT id, amount_minor AS amountMinor FROM transactions
          WHERE id IN (SELECT transaction_id FROM transaction_receipts WHERE deleted_at IS NULL
                       UNION SELECT transaction_id FROM iou_entries WHERE transaction_id IS NOT NULL)`,
      ),
      debts: await db.getAll(
        `SELECT id, party_id AS partyId, kind, amount_minor AS amountMinor, transaction_id AS entryId
           FROM iou_entries WHERE deleted_at IS NULL ORDER BY entry_date, created_at, rowid`,
      ),
      pocketChecks: await db.getAll('SELECT id, total_minor AS totalMinor, expected_minor AS expectedMinor FROM pocket_checks'),
      snapshots: await db.getAll('SELECT check_id AS checkId, amount_minor AS amountMinor FROM balance_snapshots'),
      allocations: await db.getAll(
        `SELECT id, income_transaction_id AS incomeId, amount_minor AS amountMinor, income_amount_minor AS incomeAmountMinor
           FROM pot_allocations ORDER BY rowid`,
      ),
    };
  }

  async function writeExact(exact: readonly ExactAmount[]): Promise<void> {
    const columns = new Map<string, ExactAmount[]>();
    for (const row of exact) {
      const key = `${row.table}.${row.column}`;
      const rows = columns.get(key);
      if (rows === undefined) columns.set(key, [row]);
      else rows.push(row);
    }
    for (const rows of columns.values()) {
      const [first] = rows;
      if (first === undefined) continue;
      // Table and column names come from fixed code, never from data.
      await db.run(
        `UPDATE ${first.table} SET ${first.column} = exact.minor
           FROM (SELECT json_extract(value, '$[0]') AS id, json_extract(value, '$[1]') AS minor FROM json_each(?)) AS exact
          WHERE ${first.table}.id = exact.id`,
        [JSON.stringify(rows.map((row) => [row.id, row.minor]))],
      );
    }
  }

  return {
    ledgerVersion: () => count('SELECT ledger_version AS n FROM ledger_state WHERE id = 1'),

    async hasNoAmounts() {
      const found = await count(
        `SELECT ${AMOUNT_COLUMN_LIST.map(([table, column]) => `EXISTS (SELECT 1 FROM ${table} WHERE ${column} IS NOT NULL)`).join(' OR ')} AS n`,
      );
      return found === 0;
    },

    async counts() {
      const row = await db.getFirst<CurrencyChangeCounts>(
        `SELECT (SELECT count(*) FROM transactions WHERE deleted_at IS NULL) AS entries,
                (SELECT count(*) FROM receipts WHERE deleted_at IS NULL AND typed = 0) AS receipts,
                (SELECT count(*) FROM recurring_expenses WHERE deleted_at IS NULL) AS bills,
                (SELECT count(*) FROM budgets WHERE deleted_at IS NULL) AS limits,
                (SELECT count(*) FROM iou_entries WHERE deleted_at IS NULL) AS debts,
                (SELECT count(*) FROM wishes WHERE state = 'waiting') AS wishes,
                (SELECT count(*) FROM pocket_checks WHERE deleted_at IS NULL) AS pocketChecks`,
      );
      return row ?? { entries: 0, receipts: 0, bills: 0, limits: 0, debts: 0, wishes: 0, pocketChecks: 0 };
    },

    latestEntry: () =>
      db.getFirst<AmountSample>(
        `SELECT amount_minor AS amountMinor, type, COALESCE(description, merchant) AS label FROM transactions
          WHERE deleted_at IS NULL ORDER BY transaction_date DESC, created_at DESC LIMIT 1`,
      ),

    async largestAmount() {
      const parts = AMOUNT_COLUMN_LIST.map(([table, column]) => `SELECT max(abs(${column})) AS n FROM ${table}`);
      return count(`SELECT max(n) AS n FROM (${parts.join(' UNION ALL ')})`);
    },

    countEntriesUpTo: (amountMinor) => count('SELECT count(*) AS n FROM transactions WHERE deleted_at IS NULL AND amount_minor <= ?', [amountMinor]),
    countEntriesTouchedSince: (since) => count('SELECT count(*) AS n FROM transactions WHERE created_at > ? OR updated_at > ?', [since, since]),
    receiptIds: async () => (await db.getAll<{ id: string }>('SELECT id FROM receipts')).map((row) => row.id),

    async convertAmounts(converter, receiptToleranceMinor) {
      const exact = exactAmounts(await readParts(), converter, receiptToleranceMinor);
      const values = await db.getAll<{ minor: number }>(
        AMOUNT_COLUMN_LIST.map(([table, column]) => `SELECT ${column} AS minor FROM ${table} WHERE ${column} IS NOT NULL`).join(' UNION '),
      );
      // The temporary table lives in memory only: SQLCipher is built to never put one on disk.
      await db.exec(`DROP TABLE IF EXISTS ${MAP_TABLE}`);
      await db.exec(`CREATE TEMP TABLE currency_map (old INTEGER PRIMARY KEY NOT NULL, new INTEGER NOT NULL)`);
      await db.run(`INSERT INTO ${MAP_TABLE} (old, new) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?)`, [
        JSON.stringify(values.map(({ minor }) => [minor, converter.amount(minor)])),
      ]);
      const tables = new Map<string, string[]>();
      for (const [table, column] of AMOUNT_COLUMN_LIST) tables.set(table, [...(tables.get(table) ?? []), column]);
      for (const [table, columns] of tables) {
        const next = columns.map((column) => `${column} = (SELECT new FROM ${MAP_TABLE} WHERE old = ${table}.${column})`);
        await db.run(`UPDATE ${table} SET ${next.join(', ')} WHERE ${columns.map((column) => `${column} IS NOT NULL`).join(' OR ')}`);
      }
      await db.exec(`DROP TABLE ${MAP_TABLE}`);
      await writeExact(exact);
      // What an item cost is its receipt line without the discount on it, to the cent (D-225, D-300).
      await db.run(
        `UPDATE item_purchases SET paid_minor = (SELECT l.total_minor - COALESCE(l.discount_minor, 0) FROM receipt_items l WHERE l.id = item_purchases.receipt_item_id)
          WHERE paid_minor IS NOT NULL AND receipt_item_id IN (SELECT id FROM receipt_items WHERE total_minor > COALESCE(discount_minor, 0))`,
      );
    },

    async setCurrencyColumns(code) {
      for (const table of CURRENCY_COLUMN_TABLES) await db.run(`UPDATE ${table} SET currency = ? WHERE currency <> ?`, [code, code]);
    },

    async eraseAmounts() {
      for (const statement of ERASE) await db.run(statement);
    },

    async forgetHistory() {
      await db.run('DELETE FROM action_logs');
      await db.run('DELETE FROM derived_cache');
      await db.run('DELETE FROM workflow_runs');
    },
  };
}
