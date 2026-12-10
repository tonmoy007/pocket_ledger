import type { ReceiptLine, ReceiptPhoto, ReceiptSourceBox } from '@/domain/transaction/transaction';

/** Gap between two photos on the stitched copy, where the seam marker sits (px). */
export const SEAM_GAP = 18;

export interface StitchedPart {
  readonly partNo: number;
  readonly top: number;
  readonly height: number;
}

/**
 * The stitched scanned copy (Flow D, D-100): the kept photos one under another at one width,
 * in capture order, with a gap for each seam. Only for display; the receipt was joined as text.
 */
export function stitchLayout(photos: readonly ReceiptPhoto[], width: number): { parts: StitchedPart[]; height: number } {
  const parts: StitchedPart[] = [];
  let top = 0;
  for (const photo of [...photos].sort((a, b) => a.partNo - b.partNo)) {
    if (photo.width <= 0 || photo.height <= 0) continue;
    if (parts.length > 0) top += SEAM_GAP;
    const height = Math.round((photo.height / photo.width) * width);
    parts.push({ partNo: photo.partNo, top, height });
    top += height;
  }
  return { parts, height: top };
}

/** Where a line sits on the stitched copy, or null for a line without a position (older receipts). */
export function highlightRect(
  parts: readonly StitchedPart[],
  width: number,
  line: { readonly sourcePart: number | null; readonly sourceBox: ReceiptSourceBox | null },
): { left: number; top: number; width: number; height: number } | null {
  if (line.sourcePart === null || line.sourceBox === null) return null;
  const part = parts.find((item) => item.partNo === line.sourcePart);
  if (!part) return null;
  const box = line.sourceBox;
  return {
    left: box.left * width,
    top: part.top + box.top * part.height,
    width: (box.right - box.left) * width,
    height: (box.bottom - box.top) * part.height,
  };
}

export interface ItemCategoryShare {
  /** Null: lines not sorted into a category yet. */
  readonly categoryId: string | null;
  readonly totalMinor: number;
  readonly lines: number;
}

/**
 * Receipt lines summed per line category (D-101). A view, not money: reports never read it.
 * Groups whose lines add up to zero or less are left out of the bar; largest first, unsorted last.
 */
export function itemCategoryShares(items: readonly Pick<ReceiptLine, 'categoryId' | 'totalMinor'>[]): ItemCategoryShare[] {
  const sums = new Map<string | null, { totalMinor: number; lines: number }>();
  for (const item of items) {
    const current = sums.get(item.categoryId) ?? { totalMinor: 0, lines: 0 };
    sums.set(item.categoryId, { totalMinor: current.totalMinor + item.totalMinor, lines: current.lines + 1 });
  }
  return [...sums.entries()]
    .map(([categoryId, sum]) => ({ categoryId, ...sum }))
    .filter((share) => share.totalMinor > 0)
    .sort((a, b) => Number(a.categoryId === null) - Number(b.categoryId === null) || b.totalMinor - a.totalMinor);
}

/** Six calendar months ending with `today`'s, oldest first, with months without visits as zero. */
export function monthSeries(
  rows: readonly { readonly month: string; readonly expenseMinor: number; readonly visits: number }[],
  today: string,
  months: number,
): { month: string; expenseMinor: number; visits: number }[] {
  const [year = 0, month = 1] = today.slice(0, 7).split('-').map(Number);
  const result: { month: string; expenseMinor: number; visits: number }[] = [];
  for (let back = months - 1; back >= 0; back -= 1) {
    const index = year * 12 + (month - 1) - back;
    const key = `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
    const row = rows.find((item) => item.month === key);
    result.push({ month: key, expenseMinor: row?.expenseMinor ?? 0, visits: row?.visits ?? 0 });
  }
  return result;
}
