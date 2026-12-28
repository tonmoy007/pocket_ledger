/** One line of recognized text with its position in the image, in pixels. */
export interface OcrLine {
  readonly text: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** Baseline angle in degrees, clockwise positive. Absent when the engine does not report it. */
  readonly angleDeg?: number;
}

/** OCR output for one captured part of a receipt. */
export interface OcrPage {
  readonly width: number;
  readonly height: number;
  readonly lines: readonly OcrLine[];
}

/** Where a row sits on its photo, in that photo's pixels (axis-aligned). */
export interface RowBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The photo a row was read from (an index into the scan's kept photos, top to bottom) and its place on it. */
export interface RowOrigin {
  readonly part: number;
  readonly box: RowBox;
}

/** One printed row of the receipt: text fragments ordered left to right. */
export interface ReceiptRow {
  readonly cells: readonly string[];
  readonly text: string;
  /** Absent when the row was not read from a kept photo (or in tests). */
  readonly origin?: RowOrigin;
}

export interface ParsedItem {
  readonly name: string;
  readonly quantity: number | null;
  readonly unitPriceMinor: number | null;
  /** Line total exactly as printed, unless `totalSuggested`. */
  readonly totalMinor: number;
  /**
   * The discount printed on the line, when `totalMinor` is still without it (D-300). The receipt takes
   * it off once, in its totals; only the price of the item needs it.
   */
  readonly discountMinor?: number;
  /**
   * True when the printed line total could not be read and `totalMinor` is quantity × unit price.
   * Such a line always needs review and says so on the review screen.
   */
  readonly totalSuggested?: true;
  /** True when the numbers on the line disagree with each other or the line was inferred. */
  readonly needsReview: boolean;
}

export interface ParsedReceipt {
  /** `card_slip`: printed by a card machine. It has a shop, a date and an amount, and never items. */
  readonly kind: 'receipt' | 'card_slip';
  readonly merchant: string | null;
  readonly receiptDate: string | null;
  readonly items: readonly ParsedItem[];
  readonly subtotalMinor: number | null;
  readonly taxMinor: number | null;
  readonly discountMinor: number | null;
  /** Signed rounding adjustment as printed, when the receipt has one. */
  readonly roundingMinor: number | null;
  readonly totalMinor: number | null;
  /** True when the total was read from damaged print and must be checked against the paper. */
  readonly totalNeedsReview: boolean;
  /** Rows between the first and last item that could not be read as an item. */
  readonly unreadRows: readonly string[];
  /** The index of each unread row (same order as `unreadRows`), to show its place on the photo. */
  readonly unreadRowIndexes: readonly number[];
  /** For each item, the indexes of the rows it was read from (same order as `items`). */
  readonly itemRows: readonly (readonly number[])[];
  /**
   * Item rows whose text looks like another script read as Latin letters (most likely Bangla).
   * Those items are marked for review; their amounts are never trusted without a look.
   */
  readonly otherScriptRows: number;
}

export type StitchJoinStatus = 'matched' | 'no_overlap' | 'contained';

/** How two consecutive parts were joined. Parts are numbered from 1. */
export interface StitchJoin {
  readonly upperPart: number;
  readonly lowerPart: number;
  readonly status: StitchJoinStatus;
  /** Rows the two parts had in common (0 when no overlap was found). */
  readonly overlapRows: number;
}

export interface StitchResult {
  readonly rows: readonly ReceiptRow[];
  readonly joins: readonly StitchJoin[];
}
