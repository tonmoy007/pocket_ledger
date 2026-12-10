import type { LocalDate } from '@/domain/date/local-date';

export interface AttachComparisonInput {
  readonly entryAmountMinor: number;
  readonly entryDate: LocalDate;
  /** What the entry's live receipts cover before this one. */
  readonly coveredBeforeMinor: number;
  /** What the new link covers (the receipt total for a new scan). */
  readonly newCoveredMinor: number;
  readonly receiptDate: LocalDate | null;
  /** True when the entry has no live receipt yet: only then is the date compared (D-95). */
  readonly firstReceipt: boolean;
}

export interface AttachComparison {
  readonly coveredAfterMinor: number;
  readonly amountDiffers: boolean;
  readonly dateDiffers: boolean;
}

/** D-95: after the new link, does the entry match what its receipts cover, and (first receipt only) its date? */
export function compareAttach(input: AttachComparisonInput): AttachComparison {
  const coveredAfterMinor = input.coveredBeforeMinor + input.newCoveredMinor;
  return {
    coveredAfterMinor,
    amountDiffers: coveredAfterMinor !== input.entryAmountMinor,
    dateDiffers: input.firstReceipt && input.receiptDate !== null && input.receiptDate !== input.entryDate,
  };
}

/** The user's answer on "Which is right?". Receipts are pre-selected (D-95). */
export interface AttachChoice {
  readonly amount: 'receipts' | 'entry';
  readonly date: 'receipt' | 'entry';
}

export const DEFAULT_ATTACH_CHOICE: AttachChoice = { amount: 'receipts', date: 'receipt' };

/** What changes on the entry for a comparison and a choice; empty when nothing changes. */
export function entryChangesFor(
  comparison: AttachComparison,
  choice: AttachChoice,
  receiptDate: LocalDate | null,
): { amountMinor?: number; transactionDate?: LocalDate } {
  return {
    ...(comparison.amountDiffers && choice.amount === 'receipts' ? { amountMinor: comparison.coveredAfterMinor } : {}),
    ...(comparison.dateDiffers && choice.date === 'receipt' && receiptDate !== null ? { transactionDate: receiptDate } : {}),
  };
}
