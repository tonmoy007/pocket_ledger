import type { LocalDate } from '@/domain/date/local-date';
import type { ReceiptLinkSnapshot } from '@/domain/receipt-link/link-snapshot';

import type { SqlExecutor } from '../sql-executor';

export interface NewReceiptLink {
  readonly id: string;
  readonly transactionId: string;
  readonly receiptId: string;
  readonly amountMinor: number | null;
}

/** A live expense that a scanned receipt could belong to ("Already logged this?", D-94). */
export interface LinkCandidateRow {
  readonly id: string;
  readonly amountMinor: number;
  readonly transactionDate: LocalDate;
  readonly merchant: string | null;
  readonly merchantKey: string | null;
  readonly categoryId: string | null;
  readonly categoryName: string | null;
  readonly categoryIcon: string | null;
  readonly categoryIsDefault: boolean;
  readonly source: string;
  readonly receiptCount: number;
  readonly updatedAt: string;
}

/** Spending at one shop in one month, from entries only (D-102). */
export interface ShopMonthRow {
  readonly month: string;
  readonly expenseMinor: number;
  readonly visits: number;
}

/** A line bought at one shop, from its receipts (D-101: items, not money). */
export interface ShopItemRow {
  readonly name: string;
  readonly times: number;
  readonly totalMinor: number;
  readonly categoryId: string | null;
}

export interface ReceiptLinkRepository {
  insert(link: NewReceiptLink, now: string): Promise<void>;
  /** Any link, live or not. */
  findById(id: string): Promise<ReceiptLinkSnapshot | null>;
  /** The live link between this entry and this receipt, if any. */
  findLive(transactionId: string, receiptId: string): Promise<ReceiptLinkSnapshot | null>;
  /** Live links of an entry, oldest first. */
  listForTransaction(transactionId: string): Promise<ReceiptLinkSnapshot[]>;
  /** The live link to the item list typed for an entry (D-271), if it has one. */
  findTyped(transactionId: string): Promise<ReceiptLinkSnapshot | null>;
  /** Live links of a receipt whose entries are live too, oldest first. */
  listForReceipt(receiptId: string): Promise<ReceiptLinkSnapshot[]>;
  setAmount(id: string, amountMinor: number | null, now: string): Promise<void>;
  setDeleted(id: string, deletedAt: string | null, now: string): Promise<void>;
  /** Live expenses dated inside the window that may take a receipt (D-92), newest first. */
  listCandidates(from: LocalDate, to: LocalDate): Promise<LinkCandidateRow[]>;
  /** Live expenses with this merchant key per month inside the range (D-102). */
  shopMonths(merchantKey: string, from: LocalDate, to: LocalDate): Promise<ShopMonthRow[]>;
  /** Lines of live receipts held by live entries of this shop since a date, most bought first. */
  shopItems(merchantKey: string, from: LocalDate, limit: number): Promise<ShopItemRow[]>;
  /** The merchant key of the first live entry holding a receipt, if any. */
  merchantKeyOfReceipt(receiptId: string): Promise<string | null>;
}

interface LinkRow {
  id: string;
  transaction_id: string;
  receipt_id: string;
  amount_minor: number | null;
  updated_at: string;
  deleted_at: string | null;
}

interface CandidateRow {
  id: string;
  amount_minor: number;
  transaction_date: string;
  merchant: string | null;
  merchant_key: string | null;
  category_id: string | null;
  category_name: string | null;
  category_icon: string | null;
  category_is_default: number | null;
  source: string;
  receipt_count: number;
  updated_at: string;
}

const COLUMNS = 'SELECT l.id, l.transaction_id, l.receipt_id, l.amount_minor, l.updated_at, l.deleted_at FROM transaction_receipts l';

function toSnapshot(row: LinkRow): ReceiptLinkSnapshot {
  return {
    id: row.id,
    transactionId: row.transaction_id,
    receiptId: row.receipt_id,
    amountMinor: row.amount_minor,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function createReceiptLinkRepository(db: SqlExecutor): ReceiptLinkRepository {
  return {
    async insert(link, now) {
      await db.run(
        `INSERT INTO transaction_receipts (id, transaction_id, receipt_id, amount_minor, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [link.id, link.transactionId, link.receiptId, link.amountMinor, now, now],
      );
    },

    async findById(id) {
      const row = await db.getFirst<LinkRow>(`${COLUMNS} WHERE l.id = ?`, [id]);
      return row === null ? null : toSnapshot(row);
    },

    async findLive(transactionId, receiptId) {
      const row = await db.getFirst<LinkRow>(
        `${COLUMNS} WHERE l.transaction_id = ? AND l.receipt_id = ? AND l.deleted_at IS NULL`,
        [transactionId, receiptId],
      );
      return row === null ? null : toSnapshot(row);
    },

    async listForTransaction(transactionId) {
      const rows = await db.getAll<LinkRow>(
        `${COLUMNS} WHERE l.transaction_id = ? AND l.deleted_at IS NULL ORDER BY l.created_at, l.rowid`,
        [transactionId],
      );
      return rows.map(toSnapshot);
    },

    async findTyped(transactionId) {
      const row = await db.getFirst<LinkRow>(
        `${COLUMNS} JOIN receipts r ON r.id = l.receipt_id
          WHERE l.transaction_id = ? AND l.deleted_at IS NULL AND r.typed = 1 AND r.deleted_at IS NULL
          ORDER BY l.rowid DESC LIMIT 1`,
        [transactionId],
      );
      return row === null ? null : toSnapshot(row);
    },

    async listForReceipt(receiptId) {
      const rows = await db.getAll<LinkRow>(
        `${COLUMNS} JOIN transactions t ON t.id = l.transaction_id
          WHERE l.receipt_id = ? AND l.deleted_at IS NULL AND t.deleted_at IS NULL
          ORDER BY l.created_at, l.rowid`,
        [receiptId],
      );
      return rows.map(toSnapshot);
    },

    async setAmount(id, amountMinor, now) {
      await db.run('UPDATE transaction_receipts SET amount_minor = ?, updated_at = ? WHERE id = ?', [amountMinor, now, id]);
    },

    async setDeleted(id, deletedAt, now) {
      await db.run('UPDATE transaction_receipts SET deleted_at = ?, updated_at = ? WHERE id = ?', [deletedAt, now, id]);
    },

    async listCandidates(from, to) {
      const rows = await db.getAll<CandidateRow>(
        `SELECT t.id, t.amount_minor, t.transaction_date, t.merchant, t.merchant_key, t.category_id, t.source, t.updated_at,
                c.name AS category_name, c.icon AS category_icon, c.is_default AS category_is_default,
                (SELECT count(*) FROM transaction_receipts l JOIN receipts r ON r.id = l.receipt_id AND r.typed = 0
                  WHERE l.transaction_id = t.id AND l.deleted_at IS NULL) AS receipt_count
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
          WHERE t.deleted_at IS NULL AND t.type = 'expense' AND t.source <> 'reconcile'
            AND t.transaction_date >= ? AND t.transaction_date <= ?
          ORDER BY t.transaction_date DESC, t.created_at DESC, t.id DESC
          LIMIT 200`,
        [from, to],
      );
      return rows.map((row) => ({
        id: row.id,
        amountMinor: row.amount_minor,
        transactionDate: row.transaction_date,
        merchant: row.merchant,
        merchantKey: row.merchant_key,
        categoryId: row.category_id,
        categoryName: row.category_name,
        categoryIcon: row.category_icon,
        categoryIsDefault: row.category_is_default === 1,
        source: row.source,
        receiptCount: row.receipt_count,
        updatedAt: row.updated_at,
      }));
    },

    async shopMonths(merchantKey, from, to) {
      const rows = await db.getAll<{ month: string; expense: number; visits: number }>(
        `SELECT substr(t.transaction_date, 1, 7) AS month, SUM(t.amount_minor) AS expense, count(*) AS visits
           FROM transactions t
          WHERE t.deleted_at IS NULL AND t.type = 'expense' AND t.merchant_key = ?
            AND t.transaction_date >= ? AND t.transaction_date <= ?
          GROUP BY month ORDER BY month`,
        [merchantKey, from, to],
      );
      return rows.map((row) => {
        if (!Number.isSafeInteger(row.expense)) throw new RangeError('Total is outside the safe integer range');
        return { month: row.month, expenseMinor: row.expense, visits: row.visits };
      });
    },

    async shopItems(merchantKey, from, limit) {
      // One row per line name; a receipt held by two entries of the shop counts once.
      return db.getAll<ShopItemRow>(
        `SELECT i.name AS name, count(*) AS times, SUM(i.total_minor) AS totalMinor, max(i.category_id) AS categoryId
           FROM receipt_items i
           JOIN receipts r ON r.id = i.receipt_id AND r.deleted_at IS NULL
          WHERE i.receipt_id IN (
                SELECT l.receipt_id FROM transaction_receipts l
                  JOIN transactions t ON t.id = l.transaction_id
                 WHERE l.deleted_at IS NULL AND t.deleted_at IS NULL AND t.merchant_key = ? AND t.transaction_date >= ?)
          GROUP BY lower(i.name)
          ORDER BY times DESC, totalMinor DESC, name
          LIMIT ?`,
        [merchantKey, from, Math.max(1, Math.min(50, Math.floor(limit)))],
      );
    },

    async merchantKeyOfReceipt(receiptId) {
      const row = await db.getFirst<{ k: string | null }>(
        `SELECT t.merchant_key AS k FROM transaction_receipts l JOIN transactions t ON t.id = l.transaction_id
          WHERE l.receipt_id = ? AND l.deleted_at IS NULL AND t.deleted_at IS NULL AND t.merchant_key IS NOT NULL
          ORDER BY l.created_at LIMIT 1`,
        [receiptId],
      );
      return row?.k ?? null;
    },
  };
}
