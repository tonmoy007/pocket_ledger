import type { LocalDate } from '@/domain/date/local-date';
import type { MoneyPlaceKind } from '@/domain/habit/pocket-check';

export type TransactionType = 'income' | 'expense';
/**
 * `recurring`: recorded from a bill's Paid button (SRS §23.5.15). `reconcile`: recorded by a
 * Pocket Check for money that went untracked (SRS §23.5.2).
 */
export type TransactionSource = 'manual' | 'voice' | 'receipt' | 'recurring' | 'reconcile' | 'paste';

/** Household or business money (Dokan / Ghor, SRS §23.5.13). Household unless business mode is on. */
export type Sphere = 'household' | 'business';
export const SPHERES = ['household', 'business'] as const satisfies readonly Sphere[];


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
  /** Household unless given (SRS §23.5.13). */
  readonly sphere?: Sphere;
  /** SHA-256 hex of a pasted message's reference, never the text (SRS §23.5.12). */
  readonly externalRefHash?: string | null;
  /** The wallet (money place) that paid or got the money; null or left out is "Not set" (D-262). */
  readonly moneyPlaceId?: string | null;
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
  /** Number of item lines on the entry's live receipts; 0 without a receipt. */
  readonly receiptItemCount: number;
  /** Number of live receipts linked to the entry (D-91). */
  readonly receiptCount: number;
  /** UTC ISO timestamp of the first save; orders entries within a day. */
  readonly createdAt: string;
  /** Household or business (SRS §23.5.13); optional for rows read before H3. */
  readonly sphere?: Sphere;
}

export interface TransactionMatch {
  readonly id: string;
  readonly source: TransactionSource;
  readonly merchant: string | null;
}

/** One line of a saved receipt, as read or corrected in review. Line totals are never recomputed. */
export interface ReceiptLine {
  readonly id: string;
  readonly name: string;
  readonly quantity: number | null;
  readonly unitPriceMinor: number | null;
  readonly totalMinor: number;
  /** Category of the line itself (a view, not money, D-101); null until session 6 fills it. */
  readonly categoryId: string | null;
  /** Photo the line was read from, 1 = top; null for older receipts (D-100). */
  readonly sourcePart: number | null;
  /** Where on that photo, as fractions of its width and height; null for older receipts. */
  readonly sourceBox: ReceiptSourceBox | null;
}

/** A line's position on its photo, each edge a fraction from 0 to 1 (D-100). */
export interface ReceiptSourceBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** A saved receipt with its lines and kept photos. */
export interface ReceiptDetail {
  readonly id: string;
  readonly merchant: string | null;
  readonly receiptDate: LocalDate | null;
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
  /** When it was saved, UTC. */
  readonly createdAt: string;
  /** Set when the receipt was soft-deleted with its last entry. */
  readonly deletedAt: string | null;
}

/** A receipt as one entry holds it (D-91). */
export interface LinkedReceipt extends ReceiptDetail {
  readonly linkId: string;
  /** The link's `updated_at`; removing it must name it (D-97). */
  readonly linkUpdatedAt: string;
  /** The part of the receipt this entry covers; null = the whole receipt. */
  readonly linkAmountMinor: number | null;
  /** What this link covers in poisha: its amount, or the receipt total. */
  readonly coveredMinor: number;
  /** Other live entries holding the same receipt. */
  readonly sharedWith: number;
  /** True when this entry was made by scanning this receipt (`transactions.receipt_id`). */
  readonly origin: boolean;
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
  /** Live receipts linked to the entry, oldest link first (D-91). */
  readonly receipts: readonly LinkedReceipt[];
  /** The wallet that paid or got the money (D-262); null is "Not set". */
  readonly moneyPlace: { readonly id: string; readonly name: string; readonly kind: MoneyPlaceKind } | null;
  /** Bought on shop credit: no wallet has paid yet (SRS §23.5.7). */
  readonly onShopCredit: boolean;
}
