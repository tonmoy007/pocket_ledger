import type { SpendClass } from '@/domain/category/default-categories';
import type { LocalDate } from '@/domain/date/local-date';
import type { ReceiptLineRow } from '@/domain/insights/ideas';
import type { CategoryFacts, CategoryPart, ExpenseRow } from '@/domain/insights/spending-memory';
import { isItemKind } from '@/domain/lines/item-kinds';

import type { SqlExecutor } from '../sql-executor';

/**
 * The fixed reads Spending Memory and the ideas run on (SRS §9.3, D-111). Confirmed, live expense
 * entries only; Pocket Check reconcile entries never count (SRS §23.5.2).
 */
export interface InsightRepository {
  expensesBetween(from: LocalDate, to: LocalDate): Promise<ExpenseRow[]>;
  /** The first date of any live, non-reconcile expense. */
  firstExpenseDate(): Promise<LocalDate | null>;
  categoryFacts(): Promise<Map<string, CategoryFacts>>;
  /**
   * Lines of receipts linked to exactly one live expense entry, the entry dated `from`..`to`. A
   * receipt shared across entries is left out: its lines cannot be placed in one entry.
   */
  receiptLines(from: LocalDate, to: LocalDate): Promise<ReceiptLineRow[]>;
  /** Ids of the largest live expenses dated `from`..`to`, largest first, at most `limit`. */
  largestExpenseIds(from: LocalDate, to: LocalDate, limit: number): Promise<string[]>;
  /** Insight keys starting with `prefix` put away at or after `sinceIso` (all of them when null). */
  dismissedSince(prefix: string, sinceIso: string | null): Promise<Set<string>>;
  /** Puts an insight or idea away; a second call moves its date forward. */
  dismiss(id: string, key: string, now: string): Promise<void>;
}

interface ExpenseDbRow {
  id: string;
  transaction_date: string;
  amount_minor: number;
  category_id: string | null;
  merchant_key: string | null;
  merchant: string | null;
}

interface LineDbRow {
  receipt_id: string;
  transaction_id: string;
  transaction_date: string;
  item_kind: string | null;
  total_minor: number;
}

const LIVE_EXPENSE = "t.deleted_at IS NULL AND t.type = 'expense' AND t.source <> 'reconcile'";

export function createInsightRepository(db: SqlExecutor): InsightRepository {
  return {
    async expensesBetween(from, to) {
      const rows = await db.getAll<ExpenseDbRow>(
        `SELECT t.id, t.transaction_date, t.amount_minor, t.category_id, t.merchant_key, t.merchant
           FROM transactions t
          WHERE ${LIVE_EXPENSE} AND t.transaction_date BETWEEN ? AND ?
          ORDER BY t.transaction_date, t.created_at, t.id`,
        [from, to],
      );
      const parts = new Map<string, CategoryPart[]>();
      for (const part of await db.getAll<{ transaction_id: string; category_id: string; amount_minor: number }>(
        `SELECT e.transaction_id, e.category_id, e.amount_minor
           FROM transactions t JOIN entry_categories e ON e.transaction_id = t.id
          WHERE ${LIVE_EXPENSE} AND t.transaction_date BETWEEN ? AND ?
          ORDER BY e.transaction_id, e.category_id`,
        [from, to],
      )) {
        parts.set(part.transaction_id, [...(parts.get(part.transaction_id) ?? []), { categoryId: part.category_id, amountMinor: part.amount_minor }]);
      }
      return rows.map((row) => ({
        id: row.id,
        date: row.transaction_date as LocalDate,
        amountMinor: row.amount_minor,
        categoryId: row.category_id,
        merchantKey: row.merchant_key,
        merchant: row.merchant,
        parts: parts.get(row.id),
      }));
    },

    async firstExpenseDate() {
      const row = await db.getFirst<{ first: string | null }>(`SELECT MIN(t.transaction_date) AS first FROM transactions t WHERE ${LIVE_EXPENSE}`);
      return (row?.first ?? null) as LocalDate | null;
    },

    async categoryFacts() {
      const rows = await db.getAll<{ id: string; group_id: string | null; spend_class: SpendClass }>(
        'SELECT id, group_id, spend_class FROM categories',
      );
      return new Map(rows.map((row) => [row.id, { id: row.id, groupId: row.group_id, spendClass: row.spend_class }]));
    },

    async receiptLines(from, to) {
      const rows = await db.getAll<LineDbRow>(
        `SELECT ri.receipt_id, t.id AS transaction_id, t.transaction_date, ri.item_kind, ri.total_minor
           FROM receipt_items ri
           JOIN transaction_receipts tr ON tr.receipt_id = ri.receipt_id AND tr.deleted_at IS NULL
           JOIN transactions t ON t.id = tr.transaction_id
          WHERE ${LIVE_EXPENSE} AND t.transaction_date BETWEEN ? AND ? AND ri.total_minor > 0
            AND (SELECT COUNT(*) FROM transaction_receipts o
                   JOIN transactions ot ON ot.id = o.transaction_id AND ot.deleted_at IS NULL
                  WHERE o.receipt_id = ri.receipt_id AND o.deleted_at IS NULL) = 1
          ORDER BY t.transaction_date, ri.receipt_id, ri.line_no`,
        [from, to],
      );
      return rows.map((row) => ({
        receiptId: row.receipt_id,
        entryId: row.transaction_id,
        entryDate: row.transaction_date as LocalDate,
        itemKind: row.item_kind !== null && isItemKind(row.item_kind) ? row.item_kind : null,
        totalMinor: row.total_minor,
      }));
    },

    async largestExpenseIds(from, to, limit) {
      const rows = await db.getAll<{ id: string }>(
        `SELECT t.id FROM transactions t
          WHERE ${LIVE_EXPENSE} AND t.transaction_date BETWEEN ? AND ?
          ORDER BY t.amount_minor DESC, t.transaction_date DESC, t.id
          LIMIT ?`,
        [from, to, Math.min(Math.max(Math.trunc(limit), 1), 20)],
      );
      return rows.map((row) => row.id);
    },

    async dismissedSince(prefix, sinceIso) {
      const rows = await db.getAll<{ insight_key: string }>(
        `SELECT insight_key FROM insight_dismissals
          WHERE substr(insight_key, 1, length(?)) = ? AND (? IS NULL OR dismissed_at >= ?)`,
        [prefix, prefix, sinceIso, sinceIso],
      );
      return new Set(rows.map((row) => row.insight_key));
    },

    async dismiss(id, key, now) {
      await db.run(
        `INSERT INTO insight_dismissals (id, insight_key, dismissed_at) VALUES (?, ?, ?)
           ON CONFLICT(insight_key) DO UPDATE SET dismissed_at = excluded.dismissed_at`,
        [id, key, now],
      );
    },
  };
}
