import { toMerchantKey } from '@/domain/merchant/merchant-key';
import {
  LEDGER_CURRENCY,
  type NewTransaction,
  type TransactionListItem,
  type TransactionMatch,
  type TransactionSource,
  type TransactionType,
} from '@/domain/transaction/transaction';

import type { SqlExecutor } from '../sql-executor';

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
}

export interface TransactionRepository {
  insert(transaction: NewTransaction, now: string): Promise<void>;
  /** Newest first. Soft-deleted transactions are left out. */
  listRecent(limit: number): Promise<TransactionListItem[]>;
  /** Live transactions with the same date, amount and type: possible duplicates of a new entry. */
  findByDateAndAmount(transactionDate: string, amountMinor: number, type: TransactionType): Promise<TransactionMatch[]>;
}

export function createTransactionRepository(db: SqlExecutor): TransactionRepository {
  return {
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

    async listRecent(limit) {
      const rows = await db.getAll<ListRow>(
        `SELECT t.id, t.type, t.amount_minor, t.category_id, t.merchant, t.description, t.transaction_date,
                t.source, t.receipt_id,
                c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
                c.is_default AS category_is_default,
                (SELECT count(*) FROM receipt_items i WHERE i.receipt_id = t.receipt_id) AS receipt_item_count
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
          WHERE t.deleted_at IS NULL
          ORDER BY t.transaction_date DESC, t.created_at DESC, t.id
          LIMIT ?`,
        [limit],
      );
      return rows.map((row) => ({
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
}
