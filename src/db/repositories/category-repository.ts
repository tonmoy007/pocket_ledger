import type { Category, CategorySnapshot, ManagedCategory } from '@/domain/category/category';
import type { CategoryUsage } from '@/domain/category/category-ranking';
import type { TrainingEntry } from '@/domain/category/category-suggestion';
import type { CategoryType, SpendClass } from '@/domain/category/default-categories';
import { FALLBACK_EXPENSE_GROUP, FALLBACK_INCOME_GROUP } from '@/domain/category/groups';

import type { SqlExecutor } from '../sql-executor';

interface CategoryRow {
  id: string;
  name: string;
  icon: string;
  color: string;
  type: CategoryType;
  is_default: number;
  pinned: number;
}

interface SnapshotRow extends CategoryRow {
  updated_at: string;
  deleted_at: string | null;
}

interface ManagedRow extends SnapshotRow {
  transaction_count: number;
  spend_class: SpendClass;
}

const COLUMNS = 'id, name, icon, color, type, is_default, pinned';
const SNAPSHOT_COLUMNS = `${COLUMNS}, updated_at, deleted_at`;
/** The order the user set; rows seeded after the order existed fall back to insertion order. */
const ORDER = 'ORDER BY sort_order, rowid';
/** Bound parameters per statement stay well under SQLite's limit. */
const ID_CHUNK = 500;

function toCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    color: row.color,
    type: row.type,
    isDefault: row.is_default === 1,
    pinned: row.pinned === 1,
  };
}

function toSnapshot(row: SnapshotRow): CategorySnapshot {
  return { ...toCategory(row), updatedAt: row.updated_at, deletedAt: row.deleted_at };
}

export interface NewCategoryRow {
  readonly id: string;
  readonly groupId?: string | null;
  readonly name: string;
  readonly icon: string;
  readonly color: string;
  readonly type: CategoryType;
}

export interface CategoryFields {
  readonly name: string;
  readonly icon: string;
  readonly color: string;
  readonly type: CategoryType;
}

export interface CategoryRepository {
  /** Categories that are not deleted, in the user's order. */
  listActive(): Promise<Category[]>;
  findActiveById(id: string): Promise<Category | null>;
  /** Every category, hidden ones included, with how many live transactions use it. */
  listManaged(): Promise<ManagedCategory[]>;
  /** The stored row whether live or hidden; null when there is no such id. */
  findSnapshot(id: string): Promise<CategorySnapshot | null>;
  /** Names of live categories other than `exceptId`, for duplicate checks. */
  listActiveNames(exceptId: string | null): Promise<{ id: string; name: string }[]>;
  /** Inserts at the end of the user's order. Returns false when the id already exists. */
  insert(category: NewCategoryRow, now: string): Promise<boolean>;
  update(id: string, fields: CategoryFields, now: string): Promise<void>;
  setDeleted(id: string, deletedAt: string | null, now: string): Promise<void>;
  setPinned(id: string, pinned: boolean, now: string): Promise<void>;
  /** Essential, discretionary or neutral (D-52). A preference: it does not touch `updated_at`. */
  setSpendClass(id: string, spendClass: SpendClass): Promise<void>;
  /** The category's spend class, or null when there is no such category. */
  spendClassOf(id: string): Promise<SpendClass | null>;
  /** Writes positions 1..n in the given order. Ids not listed keep their position. */
  setOrder(ids: readonly string[]): Promise<void>;
  /** Transactions (deleted ones too) of each type under this category. */
  countTransactionsByType(id: string): Promise<{ income: number; expense: number }>;
  /** Ids of every transaction under this category, deleted ones included. */
  listTransactionIds(id: string): Promise<string[]>;
  /** Live entries of `type` per category dated `from`..`to` (inclusive), for ranking the picker. */
  usage(type: 'income' | 'expense', from: string, to: string): Promise<CategoryUsage[]>;
  /** Live entries of `type` from this payee, per category. */
  payeeCounts(merchantKey: string, type: 'income' | 'expense'): Promise<{ categoryId: string; count: number }[]>;
  /** The newest live entries of `type` that have a payee or description, as training data. */
  trainingEntries(type: 'income' | 'expense', limit: number): Promise<TrainingEntry[]>;
  /** Files the given transactions under `to`, only where they are still under `from`. Returns how many moved. */
  moveTransactions(ids: readonly string[], from: string, to: string, now: string): Promise<number>;
}

export function createCategoryRepository(db: SqlExecutor): CategoryRepository {
  return {
    async listActive() {
      const rows = await db.getAll<CategoryRow>(`SELECT ${COLUMNS} FROM categories WHERE deleted_at IS NULL AND id <> 'cat_untracked' ${ORDER}`);
      return rows.map(toCategory);
    },

    async findActiveById(id) {
      const row = await db.getFirst<CategoryRow>(`SELECT ${COLUMNS} FROM categories WHERE id = ? AND deleted_at IS NULL`, [id]);
      return row ? toCategory(row) : null;
    },

    async listManaged() {
      const rows = await db.getAll<ManagedRow>(
        `SELECT ${SNAPSHOT_COLUMNS}, spend_class,
                (SELECT COUNT(*) FROM transactions t WHERE t.category_id = categories.id AND t.deleted_at IS NULL)
                + (SELECT COUNT(*) FROM entry_categories e JOIN transactions t ON t.id = e.transaction_id
                    WHERE e.category_id = categories.id AND t.category_id <> e.category_id AND t.deleted_at IS NULL)
                  AS transaction_count
           FROM categories WHERE id <> 'cat_untracked' ${ORDER}`,
      );
      return rows.map((row) => ({
        ...toCategory(row),
        hidden: row.deleted_at !== null,
        transactionCount: row.transaction_count,
        updatedAt: row.updated_at,
        spendClass: row.spend_class,
      }));
    },

    async findSnapshot(id) {
      const row = await db.getFirst<SnapshotRow>(`SELECT ${SNAPSHOT_COLUMNS} FROM categories WHERE id = ?`, [id]);
      return row ? toSnapshot(row) : null;
    },

    async listActiveNames(exceptId) {
      return db.getAll<{ id: string; name: string }>('SELECT id, name FROM categories WHERE deleted_at IS NULL AND id IS NOT ?', [
        exceptId,
      ]);
    },

    async insert(category, now) {
      const result = await db.run(
        `INSERT OR IGNORE INTO categories (id, name, icon, color, type, is_default, created_at, updated_at, sort_order, group_id)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM categories), ?)`,
        [
          category.id,
          category.name,
          category.icon,
          category.color,
          category.type,
          now,
          now,
          // A new category starts in the group it is created from, else Other (or Earnings for income).
          category.groupId ?? (category.type === 'income' ? FALLBACK_INCOME_GROUP : FALLBACK_EXPENSE_GROUP),
        ],
      );
      return result.changes === 1;
    },

    async update(id, fields, now) {
      await db.run('UPDATE categories SET name = ?, icon = ?, color = ?, type = ?, updated_at = ? WHERE id = ?', [
        fields.name,
        fields.icon,
        fields.color,
        fields.type,
        now,
        id,
      ]);
    },

    async setDeleted(id, deletedAt, now) {
      await db.run('UPDATE categories SET deleted_at = ?, updated_at = ? WHERE id = ?', [deletedAt, now, id]);
    },

    async setPinned(id, pinned, now) {
      await db.run('UPDATE categories SET pinned = ?, updated_at = ? WHERE id = ?', [pinned ? 1 : 0, now, id]);
    },

    async spendClassOf(id) {
      const row = await db.getFirst<{ spend_class: SpendClass }>('SELECT spend_class FROM categories WHERE id = ?', [id]);
      return row?.spend_class ?? null;
    },

    async setSpendClass(id, spendClass) {
      await db.run('UPDATE categories SET spend_class = ? WHERE id = ?', [spendClass, id]);
    },

    async setOrder(ids) {
      // The order is a display preference, so it does not touch `updated_at` and never conflicts with an edit.
      for (const [index, id] of ids.entries()) {
        await db.run('UPDATE categories SET sort_order = ? WHERE id = ?', [index + 1, id]);
      }
    },

    async countTransactionsByType(id) {
      const row = await db.getFirst<{ income: number | null; expense: number | null }>(
        // A receipt line under it is an expense too (D-270).
        `SELECT SUM(type = 'income') AS income, COALESCE(SUM(type = 'expense'), 0) + (SELECT COUNT(*) FROM receipt_items WHERE category_id = ?) AS expense
           FROM transactions WHERE category_id = ?`,
        [id, id],
      );
      return { income: row?.income ?? 0, expense: row?.expense ?? 0 };
    },

    async listTransactionIds(id) {
      const rows = await db.getAll<{ id: string }>('SELECT id FROM transactions WHERE category_id = ? ORDER BY rowid', [id]);
      return rows.map((row) => row.id);
    },

    async usage(type, from, to) {
      const rows = await db.getAll<{ category_id: string; uses: number; last_used: string }>(
        `SELECT category_id, COUNT(*) AS uses, MAX(transaction_date) AS last_used
           FROM transactions
          WHERE deleted_at IS NULL AND source <> 'reconcile' AND type = ? AND category_id IS NOT NULL
            AND transaction_date >= ? AND transaction_date <= ?
          GROUP BY category_id`,
        [type, from, to],
      );
      return rows.map((row) => ({ categoryId: row.category_id, uses: row.uses, lastUsed: row.last_used }));
    },

    async payeeCounts(merchantKey, type) {
      const rows = await db.getAll<{ category_id: string; count: number }>(
        `SELECT category_id, COUNT(*) AS count FROM transactions
          WHERE deleted_at IS NULL AND source <> 'reconcile' AND merchant_key = ? AND type = ? AND category_id IS NOT NULL
          GROUP BY category_id`,
        [merchantKey, type],
      );
      return rows.map((row) => ({ categoryId: row.category_id, count: row.count }));
    },

    async trainingEntries(type, limit) {
      const rows = await db.getAll<{ category_id: string; merchant: string | null; description: string | null }>(
        `SELECT category_id, merchant, description FROM transactions
          WHERE deleted_at IS NULL AND source <> 'reconcile' AND type = ? AND category_id IS NOT NULL
            AND (merchant IS NOT NULL OR description IS NOT NULL)
          ORDER BY transaction_date DESC, created_at DESC
          LIMIT ?`,
        [type, limit],
      );
      return rows.map((row) => ({ categoryId: row.category_id, merchant: row.merchant, description: row.description }));
    },

    async moveTransactions(ids, from, to, now) {
      let moved = 0;
      for (let start = 0; start < ids.length; start += ID_CHUNK) {
        const chunk = ids.slice(start, start + ID_CHUNK);
        const placeholders = chunk.map(() => '?').join(', ');
        const result = await db.run(
          `UPDATE transactions SET category_id = ?, updated_at = ?
            WHERE category_id = ? AND id IN (${placeholders})`,
          [to, now, from, ...chunk],
        );
        moved += result.changes;
      }
      return moved;
    },
  };
}
