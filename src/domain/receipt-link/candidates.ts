import { addDays, daysBetween, type LocalDate } from '@/domain/date/local-date';

/**
 * "Already logged this?" (D-94): expenses a new scan may belong to. Proposed values, kept as
 * constants until they are tuned on real receipts (execution plan §6).
 */
export const CANDIDATE_DAYS = 2;
/** Within this share of the receipt total, in percent. */
export const CANDIDATE_AMOUNT_PERCENT = 15;
export const MAX_CANDIDATES = 3;

export interface CandidateEntry {
  readonly id: string;
  readonly amountMinor: number;
  readonly transactionDate: LocalDate;
  readonly merchantKey: string | null;
}

export interface ScannedReceiptFacts {
  readonly receiptDate: LocalDate;
  readonly totalMinor: number;
  readonly merchantKey: string | null;
}

export interface AttachCandidate<T extends CandidateEntry> {
  readonly entry: T;
  /** Same date and the same amount: today's duplicate rule, used by the save dialog's fallback. */
  readonly exact: boolean;
  readonly sameShop: boolean;
}

/** The date range a repository has to search for candidates. */
export function candidateWindow(receiptDate: LocalDate): { from: LocalDate; to: LocalDate } {
  return { from: addDays(receiptDate, -CANDIDATE_DAYS), to: addDays(receiptDate, CANDIDATE_DAYS) };
}

/** Integer test for |a − b| ≤ 15% of b, without fractions of poisha. */
function closeInAmount(amountMinor: number, totalMinor: number): boolean {
  return Math.abs(amountMinor - totalMinor) * 100 <= CANDIDATE_AMOUNT_PERCENT * totalMinor;
}

/**
 * Up to three entries within two days of the receipt, and within 15% of its total or at the same
 * shop. Exact matches first, then the same shop, then the closest amount, then the closest date.
 * The caller passes only expenses that may take a receipt (D-92).
 */
export function rankCandidates<T extends CandidateEntry>(receipt: ScannedReceiptFacts, entries: readonly T[]): AttachCandidate<T>[] {
  const scored = entries
    .map((entry) => {
      const dayGap = Math.abs(daysBetween(receipt.receiptDate, entry.transactionDate));
      const sameShop = receipt.merchantKey !== null && entry.merchantKey === receipt.merchantKey;
      const exact = dayGap === 0 && entry.amountMinor === receipt.totalMinor;
      return { entry, dayGap, sameShop, exact, amountGap: Math.abs(entry.amountMinor - receipt.totalMinor) };
    })
    .filter((item) => item.dayGap <= CANDIDATE_DAYS && (item.sameShop || closeInAmount(item.entry.amountMinor, receipt.totalMinor)));
  scored.sort(
    (a, b) =>
      Number(b.exact) - Number(a.exact) ||
      Number(b.sameShop) - Number(a.sameShop) ||
      a.amountGap - b.amountGap ||
      a.dayGap - b.dayGap ||
      (a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0),
  );
  return scored.slice(0, MAX_CANDIDATES).map(({ entry, exact, sameShop }) => ({ entry, exact, sameShop }));
}
