import type { DateRange } from '@/domain/transaction/transaction-query';
import type { TransactionSource, TransactionType } from '@/domain/transaction/transaction';

import type { SqlExecutor } from '../sql-executor';

/** A live transaction with what the CSV needs to name its category. */
export interface ExportSourceRow {
  readonly id: string;
  readonly transactionDate: string;
  readonly type: TransactionType;
  readonly amountMinor: number;
  readonly currency: string;
  readonly category: { readonly id: string | null; readonly name: string | null; readonly isDefault: boolean };
  readonly merchant: string | null;
  readonly description: string | null;
  readonly notes: string | null;
  readonly source: TransactionSource;
  /** Live receipts linked to the entry (D-99). */
  readonly receiptCount: number;
  readonly walletName: string | null;
  /** What its receipt items count under each category (D-270), largest first; empty when it counts whole. */
  readonly parts: readonly { readonly category: ExportSourceRow['category']; readonly amountMinor: number }[];
}

interface Row {
  id: string;
  transaction_date: string;
  type: TransactionType;
  amount_minor: number;
  currency: string;
  category_id: string | null;
  category_name: string | null;
  category_is_default: number | null;
  merchant: string | null;
  description: string | null;
  notes: string | null;
  source: TransactionSource;
  receipt_count: number;
  wallet_name: string | null;
}

export interface ExportRepository {
  /**
   * Every live (not deleted) transaction, oldest first; only those dated inside `range` when given.
   * One reviewed query, no user SQL.
   */
  listTransactions(range?: DateRange): Promise<ExportSourceRow[]>;
}

export function createExportRepository(db: SqlExecutor): ExportRepository {
  return {
    async listTransactions(range) {
      const rows = await db.getAll<Row>(
        `SELECT t.id, t.transaction_date, t.type, t.amount_minor, t.currency, t.category_id,
                c.name AS category_name, c.is_default AS category_is_default,
                t.merchant, t.description, t.notes, t.source, p.name AS wallet_name,
                (SELECT count(*) FROM transaction_receipts l JOIN receipts r ON r.id = l.receipt_id AND r.typed = 0
                  WHERE l.transaction_id = t.id AND l.deleted_at IS NULL) AS receipt_count
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
           LEFT JOIN money_places p ON p.id = t.money_place_id
          WHERE t.deleted_at IS NULL
            AND (? IS NULL OR t.transaction_date >= ?) AND (? IS NULL OR t.transaction_date <= ?)
          ORDER BY t.transaction_date, t.created_at, t.id`,
        [range?.from ?? null, range?.from ?? null, range?.to ?? null, range?.to ?? null],
      );
      const parts = new Map<string, ExportSourceRow['parts'][number][]>();
      for (const part of await db.getAll<{ transaction_id: string; category_id: string; name: string; is_default: number; amount_minor: number }>(
        `SELECT e.transaction_id, e.category_id, c.name, c.is_default, e.amount_minor
           FROM entry_categories e
           JOIN transactions t ON t.id = e.transaction_id
           JOIN categories c ON c.id = e.category_id
          WHERE t.deleted_at IS NULL
            AND (? IS NULL OR t.transaction_date >= ?) AND (? IS NULL OR t.transaction_date <= ?)
          ORDER BY e.transaction_id, e.amount_minor DESC, e.category_id`,
        [range?.from ?? null, range?.from ?? null, range?.to ?? null, range?.to ?? null],
      )) {
        const of = parts.get(part.transaction_id) ?? [];
        of.push({ category: { id: part.category_id, name: part.name, isDefault: part.is_default === 1 }, amountMinor: part.amount_minor });
        parts.set(part.transaction_id, of);
      }
      return rows.map((row) => ({
        id: row.id,
        transactionDate: row.transaction_date,
        type: row.type,
        amountMinor: row.amount_minor,
        currency: row.currency,
        category: { id: row.category_id, name: row.category_name, isDefault: row.category_is_default === 1 },
        merchant: row.merchant,
        description: row.description,
        notes: row.notes,
        source: row.source,
        receiptCount: row.receipt_count,
        walletName: row.wallet_name,
        parts: parts.get(row.id) ?? [],
      }));
    },
  };
}
