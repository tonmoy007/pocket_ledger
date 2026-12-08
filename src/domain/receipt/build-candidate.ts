import type { LocalDate } from '@/domain/date/local-date';

import { parseReceipt } from './parse-receipt';
import { groupRows } from './rows';
import { orderParts, stitchRows } from './stitch';
import type { OcrPage, ParsedReceipt, ReceiptRow, StitchJoin } from './types';

export interface ReceiptCandidate {
  /** Number of photos the candidate was built from. */
  readonly partCount: number;
  /** The photos top to bottom, as indexes into the pages that were passed in. */
  readonly partOrder: readonly number[];
  readonly rows: readonly ReceiptRow[];
  readonly joins: readonly StitchJoin[];
  readonly parsed: ParsedReceipt;
  /** The stitched text, one printed row per line, for the user to check against. */
  readonly rawText: string;
}

export interface CandidateOptions {
  /**
   * True when the photos may not be in top-to-bottom order (a gallery selection).
   * Camera captures are taken in order and are never rearranged.
   */
  readonly reorder?: boolean;
}

/**
 * Turns the OCR output of one or more photos of a receipt into a candidate for review.
 * Pure and deterministic: the same pages always give the same candidate.
 */
export function buildReceiptCandidate(
  pages: readonly OcrPage[],
  today: LocalDate,
  options: CandidateOptions = {},
): ReceiptCandidate {
  const grouped = pages.map(groupRows);
  const partOrder = options.reorder === true ? orderParts(grouped) : grouped.map((_, index) => index);
  const stitched = stitchRows(partOrder.map((index) => grouped[index] ?? []));
  return {
    partCount: pages.length,
    partOrder,
    rows: stitched.rows,
    joins: stitched.joins,
    parsed: parseReceipt(stitched.rows, { today }),
    rawText: stitched.rows.map((row) => row.text).join('\n'),
  };
}
