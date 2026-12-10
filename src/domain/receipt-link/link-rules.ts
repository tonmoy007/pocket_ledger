import { z } from 'zod';

import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import type { TransactionSource, TransactionType } from '@/domain/transaction/transaction';

/** D-92: a receipt can feed at most this many entries, and an entry hold at most this many receipts. */
export const MAX_RECEIPTS_PER_ENTRY = 10;
export const MAX_ENTRIES_PER_RECEIPT = 10;

/** One live link between an entry and a receipt (D-91). */
export interface ReceiptLink {
  readonly id: string;
  readonly transactionId: string;
  readonly receiptId: string;
  /** The part of the receipt this entry covers; null means the whole receipt (one live link only). */
  readonly amountMinor: number | null;
}

/** What a link covers: its amount, or the receipt's total when it covers the whole receipt. */
export function coveredMinor(link: Pick<ReceiptLink, 'amountMinor'>, receiptTotalMinor: number | null): number {
  return link.amountMinor ?? receiptTotalMinor ?? 0;
}

/** D-92: which entries may take a receipt. */
export function canTakeReceipt(entry: { type: TransactionType; source: TransactionSource; deletedAt?: string | null }): boolean {
  return entry.type === 'expense' && entry.source !== 'reconcile' && (entry.deletedAt ?? null) === null;
}

export type LinkAmountProblem =
  /** Live link amounts add up to more than the receipt total (D-93). */
  | 'OVER_TOTAL'
  /** A receipt with two or more live links has a link without an amount (D-91). */
  | 'WHOLE_WITH_OTHERS'
  | 'TOO_MANY_ENTRIES';

/**
 * Checks the live links of one receipt against D-91 and D-93. Returns null when they are valid.
 * The receipt total may be null only for an old receipt typed without one; then amounts are not
 * capped, but a null amount is still allowed only alone.
 */
export function checkReceiptLinks(receiptTotalMinor: number | null, amounts: readonly (number | null)[]): LinkAmountProblem | null {
  if (amounts.length > MAX_ENTRIES_PER_RECEIPT) return 'TOO_MANY_ENTRIES';
  if (amounts.length > 1 && amounts.some((amount) => amount === null)) return 'WHOLE_WITH_OTHERS';
  if (receiptTotalMinor === null) return null;
  const sum = amounts.reduce<number>((total, amount) => total + (amount ?? receiptTotalMinor), 0);
  return sum > receiptTotalMinor ? 'OVER_TOTAL' : null;
}

/** Amount of a receipt still free for a new link: its total minus what its live links cover. */
export function remainingMinor(receiptTotalMinor: number, amounts: readonly (number | null)[]): number {
  const used = amounts.reduce<number>((total, amount) => total + (amount ?? receiptTotalMinor), 0);
  return Math.max(0, receiptTotalMinor - used);
}

export const linkAmountSchema = z.number().int().min(1).max(MAX_AMOUNT_MINOR);
