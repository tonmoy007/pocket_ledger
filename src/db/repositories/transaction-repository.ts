import type { CategoryTotal } from '@/domain/dashboard/dashboard';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import {
  ALL_TRANSACTIONS,
  MAX_PAGE_SIZE,
  type DateRange,
  type TransactionCursor,
  type TransactionPage,
  type TransactionQuery,
  type TransactionSummary,
} from '@/domain/transaction/transaction-query';
import {
  LEDGER_CURRENCY,
  type NewTransaction,
  type TransactionListItem,
  type TransactionMatch,
  type TransactionSource,
  type TransactionType,
} from '@/domain/transaction/transaction';

import type { SqlExecutor, SqlValue } from '../sql-executor';

interface ListRow {
  id: string;
  type: TransactionType;
  amount_minor: number;
  category_id: string | null;
  category_name: string | null;
  category_icon: string | null;
  category_color: string | null;
  category_is_default: number | null;
  merchant: string | null;
  description: string | null;
  transaction_date: string;
  source: TransactionSource;
  receipt_id: string | null;
  receipt_item_count: number;
  created_at: string;
}

interface CategoryTotalRow {
  category_id: string | null;
  name: string | null;
  icon: string | null;
  color: string | null;
  is_default: number | null;
  total: number;
}

interface SummaryRow {
  n: number;
  expense: number;
  income: number;
}

export interface TransactionRepository {
  insert(transaction: NewTransaction, now: string): Promise<void>;
  /** True for any row with this id, deleted or not, so a retried save is not written twice. */
  exists(id: string): Promise<boolean>;
  /** Newest first. Soft-deleted transactions are left out. */
  listRecent(limit: number): Promise<TransactionListItem[]>;
  /**
   * One page of live transactions matching the query, newest date first, then newest entry,
   * then id. Pass the previous page's cursor to continue; rows are never skipped or repeated.
   */
  listPage(query: TransactionQuery, cursor: TransactionCursor | null, limit: number): Promise<TransactionPage>;
  /** Count and integer totals of every live transaction matching the query. */
  summarize(query: TransactionQuery): Promise<TransactionSummary>;
  /** Live expenses dated inside the range, summed per category (`transactions.category_id` only, D-23). */
  expenseByCategory(range: DateRange): Promise<CategoryTotal[]>;
  /** Live transactions with the same date, amount and type: possible duplicates of a new entry. */
  findByDateAndAmount(transactionDate: string, amountMinor: number, type: TransactionType): Promise<TransactionMatch[]>;
}

/** Makes `%`, `_` and `\` in the user's text match themselves in a LIKE pattern with ESCAPE '\'. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`);
}

/** Fixed SQL fragments chosen by the query's fields; every value is a parameter. */
function whereFor(query: TransactionQuery): { sql: string; params: SqlValue[] } {
  const clauses = ['t.deleted_at IS NULL'];
  const params: SqlValue[] = [];
  if (query.type !== null) {
    clauses.push('t.type = ?');
    params.push(query.type);
  }
  if (query.categoryId !== null) {
    clauses.push('t.category_id = ?');
    params.push(query.categoryId);
  }
  if (query.from !== null) {
    clauses.push('t.transaction_date >= ?');
    params.push(query.from);
  }
  if (query.to !== null) {
    clauses.push('t.transaction_date <= ?');
    params.push(query.to);
  }
  if (query.search !== null) {
    const pattern = `%${escapeLike(query.search)}%`;
    clauses.push("(t.merchant LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\')");
    params.push(pattern, pattern);
  }
  return { sql: clauses.join(' AND '), params };
}

function toListItem(row: ListRow): TransactionListItem {
  return {
    id: row.id,
    type: row.type,
    amountMinor: row.amount_minor,
    categoryId: row.category_id,
    categoryName: row.category_name,
    categoryIcon: row.category_icon,
    categoryColor: row.category_color,
    categoryIsDefault: row.category_is_default === 1,
    merchant: row.merchant,
    description: row.description,
    transactionDate: row.transaction_date,
    source: row.source,
    receiptId: row.receipt_id,
    receiptItemCount: row.receipt_item_count,
    createdAt: row.created_at,
  };
}

function safeTotal(value: number): number {
  if (!Number.isSafeInteger(value)) throw new RangeError('Total is outside the safe integer range');
  return value;
}

export function createTransactionRepository(db: SqlExecutor): TransactionRepository {
  const repository: TransactionRepository = {
    async insert(transaction, now) {
      await db.run(
        `INSERT INTO transactions
           (id, type, amount_minor, currency, category_id, merchant, merchant_key, description, notes,
            transaction_date, source, receipt_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          transaction.id,
          transaction.type,
          transaction.amountMinor,
          LEDGER_CURRENCY,
          transaction.categoryId,
          transaction.merchant,
          toMerchantKey(transaction.merchant),
          transaction.description,
          transaction.notes,
          transaction.transactionDate,
          transaction.source,
          transaction.receiptId,
          now,
          now,
        ],
      );
    },

    async exists(id) {
      const row = await db.getFirst<{ found: number }>('SELECT 1 AS found FROM transactions WHERE id = ?', [id]);
      return row !== null;
    },

    async listRecent(limit) {
      return [...(await repository.listPage(ALL_TRANSACTIONS, null, limit)).items];
    },

    async listPage(query, cursor, limit) {
      const size = Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(limit)));
      const where = whereFor(query);
      const params = [...where.params];
      let after = '';
      if (cursor !== null) {
        after = ` AND (t.transaction_date < ?
                   OR (t.transaction_date = ? AND (t.created_at < ? OR (t.created_at = ? AND t.id < ?))))`;
        params.push(cursor.transactionDate, cursor.transactionDate, cursor.createdAt, cursor.createdAt, cursor.id);
      }
      params.push(size + 1);
      const rows = await db.getAll<ListRow>(
        `SELECT t.id, t.type, t.amount_minor, t.category_id, t.merchant, t.description, t.transaction_date,
                t.source, t.receipt_id, t.created_at,
                c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
                c.is_default AS category_is_default,
                (SELECT count(*) FROM receipt_items i WHERE i.receipt_id = t.receipt_id) AS receipt_item_count
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
          WHERE ${where.sql}${after}
          ORDER BY t.transaction_date DESC, t.created_at DESC, t.id DESC
          LIMIT ?`,
        params,
      );
      const items = rows.slice(0, size).map(toListItem);
      const last = items[items.length - 1];
      return {
        items,
        nextCursor:
          rows.length > size && last ? { transactionDate: last.transactionDate, createdAt: last.createdAt, id: last.id } : null,
      };
    },

    async summarize(query) {
      const where = whereFor(query);
      const row = await db.getFirst<SummaryRow>(
        `SELECT count(*) AS n,
                COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_minor END), 0) AS expense,
                COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_minor END), 0) AS income
           FROM transactions t
          WHERE ${where.sql}`,
        where.params,
      );
      return {
        count: row?.n ?? 0,
        expenseMinor: safeTotal(row?.expense ?? 0),
        incomeMinor: safeTotal(row?.income ?? 0),
      };
    },

    async expenseByCategory(range) {
      const rows = await db.getAll<CategoryTotalRow>(
        `SELECT t.category_id, c.name, c.icon, c.color, c.is_default, SUM(t.amount_minor) AS total
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
          WHERE t.deleted_at IS NULL AND t.type = 'expense'
            AND t.transaction_date >= ? AND t.transaction_date <= ?
          GROUP BY t.category_id
          ORDER BY total DESC, t.category_id`,
        [range.from, range.to],
      );
      return rows.map((row) => ({
        categoryId: row.category_id,
        name: row.name,
        icon: row.icon,
        color: row.color,
        isDefault: row.is_default === 1,
        totalMinor: safeTotal(row.total),
      }));
    },

    async findByDateAndAmount(transactionDate, amountMinor, type) {
      return db.getAll<TransactionMatch>(
        `SELECT id, source, merchant FROM transactions
          WHERE transaction_date = ? AND amount_minor = ? AND type = ? AND deleted_at IS NULL
          ORDER BY created_at`,
        [transactionDate, amountMinor, type],
      );
    },
  };
  return repository;
}
