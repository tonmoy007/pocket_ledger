import type { LocalDate } from '@/domain/date/local-date';

export type TransactionType = 'income' | 'expense';
/**
 * `recurring`: recorded from a bill's Paid button (SRS §23.5.15). `reconcile`: recorded by a
 * Pocket Check for money that went untracked (SRS §23.5.2).
 */
export type TransactionSource = 'manual' | 'voice' | 'receipt' | 'recurring' | 'reconcile';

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

/** One line of a saved receipt, as read or corrected in review. Line totals are never recomputed. */
export interface ReceiptLine {
  readonly name: string;
  readonly quantity: number | null;
  readonly unitPriceMinor: number | null;
  readonly totalMinor: number;
}

/** The receipt behind a receipt entry, for the detail screen. */
export interface ReceiptDetail {
  readonly id: string;
  readonly merchant: string | null;
  readonly subtotalMinor: number | null;
  readonly taxMinor: number | null;
  readonly discountMinor: number | null;
  readonly roundingMinor: number | null;
  readonly totalMinor: number | null;
  /** Number of photos it was read from. */
  readonly partCount: number;
  readonly items: readonly ReceiptLine[];
  /** Kept photos in capture order; empty when the user chose not to keep them. */
  readonly photos: readonly ReceiptPhoto[];
}

/** A kept receipt photo. `path` is relative to the app's private document directory. */
export interface ReceiptPhoto {
  readonly partNo: number;
  readonly path: string;
  readonly width: number;
  readonly height: number;
}

/** Everything the detail screen shows about one live transaction. */
export interface TransactionDetail extends TransactionListItem {
  readonly notes: string | null;
  /** UTC ISO timestamp of the last change; an edit or delete must name it so it never overwrites a newer change. */
  readonly updatedAt: string;
  readonly receipt: ReceiptDetail | null;
}
