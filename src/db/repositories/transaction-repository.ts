import type { MoneyPlaceKind } from '@/domain/habit/pocket-check';
import type { Working } from '@/domain/insights/working';
import type { CategoryTotal } from '@/domain/dashboard/dashboard';
import type { KeyedTotals } from '@/domain/report/report';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import {
  ALL_TRANSACTIONS,
  MAX_PAGE_SIZE,
  NO_WALLET,
  type DateRange,
  type TransactionCursor,
  type TransactionPage,
  type TransactionQuery,
  type TransactionSummary,
} from '@/domain/transaction/transaction-query';
import type { PastEntryText } from '@/domain/transaction/past-texts';
import type { TransactionChanges, TransactionSnapshot } from '@/domain/transaction/transaction-edit';
import {
  type NewTransaction,
  type Sphere,
  type TransactionDetail,
  type TransactionListItem,
  type TransactionMatch,
  type TransactionSource,
  type TransactionType,
} from '@/domain/transaction/transaction';

import type { SqlExecutor, SqlValue } from '../sql-executor';

import { LEDGER_CURRENCY_SQL } from './ledger-currency';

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
  receipt_count: number;
  other_category_count: number;
  part_minor: number;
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

interface KeyedRow {
  k: string;
  expense: number;
  income: number;
}

interface DetailRow extends ListRow {
  one_category: number;
  sphere: Sphere;
  place_id: string | null;
  place_name: string | null;
  place_kind: MoneyPlaceKind | null;
  on_credit: number;
  notes: string | null;
  updated_at: string;
}

interface SnapshotRow {
  id: string;
  type: TransactionType;
  amount_minor: number;
  category_id: string | null;
  merchant: string | null;
  description: string | null;
  notes: string | null;
  transaction_date: string;
  source: TransactionSource;
  receipt_id: string | null;
  updated_at: string;
  deleted_at: string | null;
  sphere: 'household' | 'business';
  money_place_id: string | null;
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
  /** Payees and descriptions of the newest live entries of `type`, for suggestions (D-275). */
  pastTexts(type: TransactionType, limit: number): Promise<PastEntryText[]>;
  /** Newest first. Soft-deleted transactions are left out. */
  listRecent(limit: number): Promise<TransactionListItem[]>;
  /**
   * One page of live transactions matching the query, newest date first, then newest entry,
   * then id. Pass the previous page's cursor to continue; rows are never skipped or repeated.
   */
  listPage(query: TransactionQuery, cursor: TransactionCursor | null, limit: number): Promise<TransactionPage>;
  /** Count and integer totals of every live transaction matching the query. */
  summarize(query: TransactionQuery): Promise<TransactionSummary>;
  /** Live expenses dated inside the range, summed per category (a receipt's items under their own categories, D-270). */
  expenseByCategory(range: DateRange): Promise<CategoryTotal[]>;
  /** Live entries of one type dated inside the range, summed per category. */
  totalsByCategory(range: DateRange, type: TransactionType): Promise<CategoryTotal[]>;
  /** Live entries inside the range, summed per type and category id. */
  categorySums(range: DateRange): Promise<{ readonly type: TransactionType; readonly categoryId: string | null; readonly totalMinor: number }[]>;
  /** Income and expense per calendar date inside the range; dates without entries are left out. */
  dailyTotals(range: DateRange): Promise<KeyedTotals[]>;
  /** Income and expense per month (`YYYY-MM`) inside the range; months without entries are left out. */
  monthlyTotals(range: DateRange): Promise<KeyedTotals[]>;
  /** The largest live entries of one type inside the range, largest first. */
  largest(range: DateRange, type: TransactionType, limit: number): Promise<TransactionListItem[]>;
  /** True when at least one live transaction exists. */
  hasAny(): Promise<boolean>;
  /** One live transaction with its category, without its receipts. Null when missing or deleted. */
  findDetail(id: string): Promise<Omit<TransactionDetail, 'receipts'> | null>;
  /** The stored state of any transaction, deleted or not, for edits and undo. */
  findSnapshot(id: string): Promise<TransactionSnapshot | null>;
  /** Writes the editable fields and the merchant key. Call inside a transaction. */
  update(id: string, changes: TransactionChanges, now: string): Promise<void>;
  /** Counts the entry whole under its category, or by its receipt items again (D-270). */
  setOneCategory(id: string, oneCategory: boolean, now: string): Promise<void>;
  /** Soft-deletes (`deletedAt` set) or restores (`null`) a transaction. */
  setDeleted(id: string, deletedAt: string | null, now: string): Promise<void>;
  /** Live transactions with the same date, amount and type: possible duplicates of a new entry. */
  findByDateAndAmount(transactionDate: string, amountMinor: number, type: TransactionType): Promise<TransactionMatch[]>;
  /**
   * The entries behind an insight, idea or answer (`Working`), newest first, at most `limit`, with
   * their count and total. Pocket Check reconcile entries are never included.
   */
  listWorking(working: Working, limit: number): Promise<{ items: TransactionListItem[]; count: number; totalMinor: number }>;
}

/** Parts of a query over `transactions t`; `part` goes in the select list, so its parameters come first. */
interface Where {
  readonly sql: string;
  readonly params: SqlValue[];
  /** What an entry counts: its amount, or only its items in the categories asked for (D-270). */
  readonly part: { readonly sql: string; readonly params: SqlValue[] };
}

const RECEIPT_COUNTS = `
                 (SELECT count(*) FROM transaction_receipts l JOIN receipt_items i ON i.receipt_id = l.receipt_id
                   WHERE l.transaction_id = t.id AND l.deleted_at IS NULL) AS receipt_item_count,
                 (SELECT count(*) FROM transaction_receipts l JOIN receipts r ON r.id = l.receipt_id AND r.typed = 0
                   WHERE l.transaction_id = t.id AND l.deleted_at IS NULL) AS receipt_count,
                 (SELECT count(*) FROM entry_categories e
                   WHERE e.transaction_id = t.id AND e.category_id <> t.category_id) AS other_category_count`;

const placeholders = (count: number) => Array(count).fill('?').join(', ');

/** Entries with something under one of `count` categories. Takes the ids twice. */
function inCategories(count: number): string {
  return `(EXISTS (SELECT 1 FROM entry_categories e WHERE e.transaction_id = t.id AND e.category_id IN (${placeholders(count)}))
           OR (t.category_id IN (${placeholders(count)}) AND NOT EXISTS (SELECT 1 FROM entry_categories e WHERE e.transaction_id = t.id)))`;
}

function partOf(categoryIds: readonly string[]): Where['part'] {
  if (categoryIds.length === 0) return { sql: 't.amount_minor', params: [] };
  return {
    sql: `COALESCE((SELECT SUM(e.amount_minor) FROM entry_categories e WHERE e.transaction_id = t.id AND e.category_id IN (${placeholders(categoryIds.length)})), t.amount_minor)`,
    params: [...categoryIds],
  };
}

/** Fixed SQL for a `Working`; lists of ids become one placeholder each, every value a parameter. */
function workingWhere(working: Working): Where {
  const clauses = ['t.deleted_at IS NULL', "t.source <> 'reconcile'", 't.type = ?', 't.transaction_date >= ?', 't.transaction_date <= ?'];
  const params: SqlValue[] = [working.type, working.from, working.to];
  if (working.categoryIds !== null) {
    if (working.categoryIds.length === 0) clauses.push('0');
    else {
      clauses.push(inCategories(working.categoryIds.length));
      params.push(...working.categoryIds, ...working.categoryIds);
    }
  }
  if (working.merchantKey !== null) {
    clauses.push('t.merchant_key = ?');
    params.push(working.merchantKey);
  }
  if (working.transactionIds !== null) {
    if (working.transactionIds.length === 0) clauses.push('0');
    else {
      clauses.push(`t.id IN (${working.transactionIds.map(() => '?').join(', ')})`);
      params.push(...working.transactionIds);
    }
  }
  return { sql: clauses.join(' AND '), params, part: partOf(working.categoryIds ?? []) };
}

/** Makes `%`, `_` and `\` in the user's text match themselves in a LIKE pattern with ESCAPE '\'. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`);
}

/** Fixed SQL fragments chosen by the query's fields; every value is a parameter. */
function whereFor(query: TransactionQuery): Where {
  const clauses = ['t.deleted_at IS NULL'];
  const params: SqlValue[] = [];
  if (query.type !== null) {
    clauses.push('t.type = ?');
    params.push(query.type);
  }
  if (query.categoryId !== null) {
    clauses.push(inCategories(1));
    params.push(query.categoryId, query.categoryId);
  }
  if (query.from !== null) {
    clauses.push('t.transaction_date >= ?');
    params.push(query.from);
  }
  if (query.to !== null) {
    clauses.push('t.transaction_date <= ?');
    params.push(query.to);
  }
  if (query.source !== null) {
    clauses.push('t.source = ?');
    params.push(query.source);
  }
  if (query.sphere != null) {
    clauses.push('t.sphere = ?');
    params.push(query.sphere);
  }
  if (query.moneyPlaceId === NO_WALLET) {
    clauses.push('t.money_place_id IS NULL');
  } else if (query.moneyPlaceId != null) {
    clauses.push('t.money_place_id = ?');
    params.push(query.moneyPlaceId);
  }
  if (query.search !== null) {
    const pattern = `%${escapeLike(query.search)}%`;
    clauses.push("(t.merchant LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\')");
    params.push(pattern, pattern);
  }
  return { sql: clauses.join(' AND '), params, part: partOf(query.categoryId === null ? [] : [query.categoryId]) };
}

/** The rows of every entry list. `part` is what each entry counts under the categories asked for (D-270). */
function listRows(part: string): string {
  return `SELECT t.id, t.type, t.amount_minor, t.category_id, t.merchant, t.description, t.transaction_date,
                 t.source, t.receipt_id, t.created_at, ${part} AS part_minor,
                 c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
                 c.is_default AS category_is_default, ${RECEIPT_COUNTS}
            FROM transactions t
            LEFT JOIN categories c ON c.id = t.category_id`;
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
    receiptCount: row.receipt_count,
    otherCategoryCount: row.other_category_count,
    partMinor: row.part_minor,
    createdAt: row.created_at,
  };
}

function safeTotal(value: number): number {
  if (!Number.isSafeInteger(value)) throw new RangeError('Total is outside the safe integer range');
  return value;
}

function toKeyedTotals(row: KeyedRow): KeyedTotals {
  return { key: row.k, expenseMinor: safeTotal(row.expense), incomeMinor: safeTotal(row.income) };
}

function toSnapshot(row: SnapshotRow): TransactionSnapshot {
  return {
    id: row.id,
    type: row.type,
    amountMinor: row.amount_minor,
    categoryId: row.category_id,
    merchant: row.merchant,
    description: row.description,
    notes: row.notes,
    transactionDate: row.transaction_date,
    source: row.source,
    receiptId: row.receipt_id,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    sphere: row.sphere,
    moneyPlaceId: row.money_place_id,
  };
}

export function createTransactionRepository(db: SqlExecutor): TransactionRepository {
  const repository: TransactionRepository = {
    async insert(transaction, now) {
      await db.run(
        `INSERT INTO transactions
           (id, type, amount_minor, currency, category_id, merchant, merchant_key, description, notes,
            transaction_date, source, receipt_id, sphere, external_ref_hash, money_place_id, created_at, updated_at)
         VALUES (?, ?, ?, ${LEDGER_CURRENCY_SQL}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          transaction.id,
          transaction.type,
          transaction.amountMinor,
          transaction.categoryId,
          transaction.merchant,
          toMerchantKey(transaction.merchant),
          transaction.description,
          transaction.notes,
          transaction.transactionDate,
          transaction.source,
          transaction.receiptId,
          transaction.sphere ?? 'household',
          transaction.externalRefHash ?? null,
          transaction.moneyPlaceId ?? null,
          now,
          now,
        ],
      );
    },

    async exists(id) {
      const row = await db.getFirst<{ found: number }>('SELECT 1 AS found FROM transactions WHERE id = ?', [id]);
      return row !== null;
    },

    async pastTexts(type, limit) {
      return db.getAll<PastEntryText>(
        `SELECT merchant, description, category_id AS categoryId, money_place_id AS moneyPlaceId, transaction_date AS date
           FROM transactions
          WHERE deleted_at IS NULL AND source <> 'reconcile' AND type = ? AND (merchant IS NOT NULL OR description IS NOT NULL)
          ORDER BY transaction_date DESC, created_at DESC
          LIMIT ?`,
        [type, limit],
      );
    },

    async listRecent(limit) {
      return [...(await repository.listPage(ALL_TRANSACTIONS, null, limit)).items];
    },

    async listPage(query, cursor, limit) {
      const size = Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(limit)));
      const where = whereFor(query);
      const params = [...where.part.params, ...where.params];
      let after = '';
      if (cursor !== null) {
        after = ` AND (t.transaction_date < ?
                   OR (t.transaction_date = ? AND (t.created_at < ? OR (t.created_at = ? AND t.id < ?))))`;
        params.push(cursor.transactionDate, cursor.transactionDate, cursor.createdAt, cursor.createdAt, cursor.id);
      }
      params.push(size + 1);
      const rows = await db.getAll<ListRow>(
        `${listRows(where.part.sql)}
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

    async listWorking(working, limit) {
      const where = workingWhere(working);
      const size = Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(limit)));
      const [rows, totals] = await Promise.all([
        db.getAll<ListRow>(
          `${listRows(where.part.sql)}
            WHERE ${where.sql}
            ORDER BY t.transaction_date DESC, t.created_at DESC, t.id DESC
            LIMIT ?`,
          [...where.part.params, ...where.params, size],
        ),
        db.getFirst<{ n: number; total: number }>(
          `SELECT count(*) AS n, COALESCE(SUM(${where.part.sql}), 0) AS total FROM transactions t WHERE ${where.sql}`,
          [...where.part.params, ...where.params],
        ),
      ]);
      return { items: rows.map(toListItem), count: totals?.n ?? 0, totalMinor: safeTotal(totals?.total ?? 0) };
    },

    async summarize(query) {
      const where = whereFor(query);
      const row = await db.getFirst<SummaryRow>(
        `SELECT count(*) AS n,
                COALESCE(SUM(CASE WHEN type = 'expense' THEN part END), 0) AS expense,
                COALESCE(SUM(CASE WHEN type = 'income' THEN part END), 0) AS income
           FROM (SELECT t.type, ${where.part.sql} AS part FROM transactions t WHERE ${where.sql})`,
        [...where.part.params, ...where.params],
      );
      return {
        count: row?.n ?? 0,
        expenseMinor: safeTotal(row?.expense ?? 0),
        incomeMinor: safeTotal(row?.income ?? 0),
      };
    },

    expenseByCategory: (range) => repository.totalsByCategory(range, 'expense'),

    async totalsByCategory(range, type) {
      const rows = await db.getAll<CategoryTotalRow>(
        `SELECT t.category_id, c.name, c.icon, c.color, c.is_default, SUM(t.amount_minor) AS total
           FROM category_spending t
           LEFT JOIN categories c ON c.id = t.category_id
          WHERE t.deleted_at IS NULL AND t.type = ?
            AND t.transaction_date >= ? AND t.transaction_date <= ?
          GROUP BY t.category_id
          ORDER BY total DESC, t.category_id`,
        [type, range.from, range.to],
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

    async categorySums(range) {
      const rows = await db.getAll<{ type: TransactionType; category_id: string | null; total: number }>(
        `SELECT t.type, t.category_id, SUM(t.amount_minor) AS total
           FROM category_spending t
          WHERE t.deleted_at IS NULL AND t.transaction_date >= ? AND t.transaction_date <= ?
          GROUP BY t.type, t.category_id`,
        [range.from, range.to],
      );
      return rows.map((row) => ({ type: row.type, categoryId: row.category_id, totalMinor: safeTotal(row.total) }));
    },

    async dailyTotals(range) {
      const rows = await db.getAll<KeyedRow>(
        `SELECT t.transaction_date AS k,
                COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_minor END), 0) AS expense,
                COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_minor END), 0) AS income
           FROM transactions t
          WHERE t.deleted_at IS NULL AND t.transaction_date >= ? AND t.transaction_date <= ?
          GROUP BY t.transaction_date
          ORDER BY t.transaction_date`,
        [range.from, range.to],
      );
      return rows.map(toKeyedTotals);
    },

    async monthlyTotals(range) {
      const rows = await db.getAll<KeyedRow>(
        `SELECT substr(t.transaction_date, 1, 7) AS k,
                COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_minor END), 0) AS expense,
                COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_minor END), 0) AS income
           FROM transactions t
          WHERE t.deleted_at IS NULL AND t.transaction_date >= ? AND t.transaction_date <= ?
          GROUP BY k
          ORDER BY k`,
        [range.from, range.to],
      );
      return rows.map(toKeyedTotals);
    },

    async largest(range, type, limit) {
      const size = Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(limit)));
      const rows = await db.getAll<ListRow>(
        `${listRows('t.amount_minor')}
          WHERE t.deleted_at IS NULL AND t.type = ? AND t.transaction_date >= ? AND t.transaction_date <= ?
          ORDER BY t.amount_minor DESC, t.transaction_date DESC, t.id
          LIMIT ?`,
        [type, range.from, range.to, size],
      );
      return rows.map(toListItem);
    },

    async hasAny() {
      const row = await db.getFirst<{ found: number }>('SELECT 1 AS found FROM transactions WHERE deleted_at IS NULL LIMIT 1');
      return row !== null;
    },

    async findDetail(id) {
      const row = await db.getFirst<DetailRow>(
        `SELECT t.id, t.type, t.amount_minor, t.category_id, t.merchant, t.description, t.notes, t.transaction_date,
                t.source, t.receipt_id, t.created_at, t.updated_at, t.sphere,
                p.id AS place_id, p.name AS place_name, p.kind AS place_kind,
                EXISTS (SELECT 1 FROM iou_entries i WHERE i.transaction_id = t.id AND i.deleted_at IS NULL) AS on_credit,
                c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
                c.is_default AS category_is_default, t.one_category, t.amount_minor AS part_minor, ${RECEIPT_COUNTS}
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
           LEFT JOIN money_places p ON p.id = t.money_place_id
          WHERE t.id = ? AND t.deleted_at IS NULL`,
        [id],
      );
      if (row === null) return null;
      const parts = await db.getAll<{ category_id: string; name: string; icon: string; color: string; is_default: number; amount_minor: number }>(
        `SELECT e.category_id, c.name, c.icon, c.color, c.is_default, e.amount_minor
           FROM entry_categories e JOIN categories c ON c.id = e.category_id
          WHERE e.transaction_id = ? ORDER BY e.amount_minor DESC, e.category_id`,
        [id],
      );
      return {
            ...toListItem(row),
            oneCategory: row.one_category === 1,
            categoryParts: parts.map((part) => ({
              categoryId: part.category_id,
              name: part.name,
              icon: part.icon,
              color: part.color,
              isDefault: part.is_default === 1,
              amountMinor: part.amount_minor,
            })),
            sphere: row.sphere,
            notes: row.notes,
            updatedAt: row.updated_at,
            moneyPlace: row.place_id === null || row.place_name === null || row.place_kind === null ? null : { id: row.place_id, name: row.place_name, kind: row.place_kind },
            onShopCredit: row.on_credit === 1,
          };
    },

    async findSnapshot(id) {
      const row = await db.getFirst<SnapshotRow>(
        `SELECT id, type, amount_minor, category_id, merchant, description, notes, transaction_date, source,
                receipt_id, updated_at, deleted_at, sphere, money_place_id
           FROM transactions WHERE id = ?`,
        [id],
      );
      return row === null ? null : toSnapshot(row);
    },

    async update(id, changes, now) {
      await db.run(
        `UPDATE transactions
            SET type = ?, amount_minor = ?, category_id = ?, merchant = ?, merchant_key = ?, description = ?,
                notes = ?, transaction_date = ?, sphere = COALESCE(?, sphere),
                money_place_id = CASE WHEN ? THEN ? ELSE money_place_id END, updated_at = ?
          WHERE id = ?`,
        [
          changes.type,
          changes.amountMinor,
          changes.categoryId,
          changes.merchant,
          toMerchantKey(changes.merchant),
          changes.description,
          changes.notes,
          changes.transactionDate,
          changes.sphere ?? null,
          changes.moneyPlaceId === undefined ? 0 : 1,
          changes.moneyPlaceId ?? null,
          now,
          id,
        ],
      );
    },

    async setOneCategory(id, oneCategory, now) {
      await db.run('UPDATE transactions SET one_category = ?, updated_at = ? WHERE id = ?', [oneCategory ? 1 : 0, now, id]);
    },

    async setDeleted(id, deletedAt, now) {
      await db.run('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?', [deletedAt, now, id]);
    },

    async findByDateAndAmount(transactionDate, amountMinor, type) {
      return db.getAll<TransactionMatch>(
        `SELECT id, source, merchant FROM transactions
          WHERE transaction_date = ? AND amount_minor = ? AND type = ? AND deleted_at IS NULL AND source <> 'reconcile'
          ORDER BY created_at`,
        [transactionDate, amountMinor, type],
      );
    },
  };
  return repository;
}
