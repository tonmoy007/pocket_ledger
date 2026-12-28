import type { LocalDate } from '@/domain/date/local-date';
import type { CategorySource } from '@/domain/lines/detector';
import type { ItemKind } from '@/domain/lines/item-kinds';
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
  /** Number of items: lines on its live receipts, or typed by hand; 0 without any. */
  readonly receiptItemCount: number;
  /** Number of live receipts linked to the entry (D-91); a typed item list is not one. */
  readonly receiptCount: number;
  /** Categories its receipt items count under besides its own (D-270). */
  readonly otherCategoryCount: number;
  /** What it counts in a list of some categories; the whole amount in any other list. */
  readonly partMinor: number;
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
  /** Taken off on the line itself, when `totalMinor` is still without it (D-300). */
  readonly discountMinor: number | null;
  /** Category the line counts under (D-270); null counts under the entry's own. */
  readonly categoryId: string | null;
  /** `unsure` until the user confirms it: it counts under the entry's own category till then. */
  readonly categoryBand: 'sure' | 'unsure' | null;
  /** Which layer chose the category (D-105); null for older lines and lines that follow the entry. */
  readonly categorySource: CategorySource | null;
  readonly itemKind: ItemKind | null;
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
  /** A list of items the user typed, not a receipt (D-271). */
  readonly typed: boolean;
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
  /** How many entries an earlier split made of it, when they can be put back as one (D-270); else 0. */
  readonly splitParts: number;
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

/** What an entry counts under one category. */
export interface EntryCategoryPart {
  readonly categoryId: string;
  readonly name: string;
  readonly icon: string;
  readonly color: string;
  readonly isDefault: boolean;
  readonly amountMinor: number;
}

/** Everything the detail screen shows about one live transaction. */
export interface TransactionDetail extends TransactionListItem {
  readonly notes: string | null;
  /** What its receipt items count under each category, largest first, adding up to the amount; empty when it counts whole (D-270). */
  readonly categoryParts: readonly EntryCategoryPart[];
  /** The user chose to count it whole under its category. */
  readonly oneCategory: boolean;
  /** UTC ISO timestamp of the last change; an edit or delete must name it so it never overwrites a newer change. */
  readonly updatedAt: string;
  /** Live receipts linked to the entry, oldest link first (D-91). */
  readonly receipts: readonly LinkedReceipt[];
  /** The wallet that paid or got the money (D-262); null is "Not set". */
  readonly moneyPlace: { readonly id: string; readonly name: string; readonly kind: MoneyPlaceKind } | null;
  /** Bought on shop credit: no wallet has paid yet (SRS §23.5.7). */
  readonly onShopCredit: boolean;
}
