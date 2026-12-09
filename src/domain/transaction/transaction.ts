import type { LocalDate } from '@/domain/date/local-date';

export type TransactionType = 'income' | 'expense';
export type TransactionSource = 'manual' | 'voice' | 'receipt';

/** Phase 1 keeps one currency so totals never mix currencies. */
export const LEDGER_CURRENCY = 'BDT';

export interface NewTransaction {
  readonly id: string;
  readonly type: TransactionType;
  /** Positive integer poisha. The direction comes from `type`. */
  readonly amountMinor: number;
  readonly categoryId: string | null;
  readonly merchant: string | null;
  readonly description: string | null;
  readonly notes: string | null;
  readonly transactionDate: LocalDate;
  readonly source: TransactionSource;
  readonly receiptId: string | null;
}

export interface TransactionListItem {
  readonly id: string;
  readonly type: TransactionType;
  readonly amountMinor: number;
  readonly categoryId: string | null;
  readonly categoryName: string | null;
  readonly categoryIcon: string | null;
  readonly categoryColor: string | null;
  readonly categoryIsDefault: boolean;
  readonly merchant: string | null;
  readonly description: string | null;
  readonly transactionDate: LocalDate;
  readonly source: TransactionSource;
  readonly receiptId: string | null;
  /** Number of item lines on the linked receipt; 0 without a receipt. */
  readonly receiptItemCount: number;
  /** UTC ISO timestamp of the first save; orders entries within a day. */
  readonly createdAt: string;
}

export interface TransactionMatch {
  readonly id: string;
  readonly source: TransactionSource;
  readonly merchant: string | null;
}
