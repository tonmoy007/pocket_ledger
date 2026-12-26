import { withoutSidewaysText } from './page-angle';
import type { OcrPage, ReceiptRow, RowBox } from './types';

/** Tilt beyond this is treated as noise, not as the angle of the receipt. */
const MAX_SKEW_DEG = 20;
/** Two fragments share a row when their centres differ by less than this share of the text height. */
const SAME_ROW_TOLERANCE = 0.5;
const MIN_TEXT_HEIGHT = 4;

interface PlacedLine {
  readonly text: string;
  /** The line's box as the engine reported it, on the unrotated photo. */
  readonly box: RowBox;
  readonly x: number;
  readonly y: number;
  readonly height: number;
}

interface RowAccumulator {
  members: PlacedLine[];
  y: number;
  height: number;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  if (sorted.length % 2 === 1) return upper;
  return ((sorted[middle - 1] ?? upper) + upper) / 2;
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * Groups recognized text fragments into printed rows, top to bottom, each row left to right.
 *
 * OCR engines often return the item name and the price of one printed row as separate
 * fragments. A hand-held photo is also rarely straight, so positions are first rotated
 * back by the median text angle before fragments are matched by height on the page.
 */
export function groupRows(page: OcrPage, part = 0): ReceiptRow[] {
  const lines = withoutSidewaysText(page.lines)
    .map((line) => ({ ...line, text: line.text.replace(/\s+/g, ' ').trim() }))
    .filter((line) => line.text.length > 0 && line.width > 0 && line.height > 0);
  if (lines.length === 0) return [];

  const angles = lines
    .map((line) => line.angleDeg)
    .filter((angle): angle is number => typeof angle === 'number' && Number.isFinite(angle) && Math.abs(angle) <= MAX_SKEW_DEG);
  const skew = angles.length > 0 ? (median(angles) * Math.PI) / 180 : 0;
  const cos = Math.cos(skew);
  const sin = Math.sin(skew);
  const absSin = Math.abs(sin);
  const cos2 = cos * cos - sin * sin;

  const placed: PlacedLine[] = lines.map((line) => {
    const centreX = line.left + line.width / 2;
    const centreY = line.top + line.height / 2;
    // The reported box is axis-aligned, so a tilted line has an inflated height. Undo that.
    const trueHeight = (line.height * cos - line.width * absSin) / cos2;
    const trueWidth = (line.width * cos - line.height * absSin) / cos2;
    const height = Math.max(MIN_TEXT_HEIGHT, Number.isFinite(trueHeight) ? trueHeight : line.height);
    const width = Math.max(0, Number.isFinite(trueWidth) ? trueWidth : line.width);
    const rotatedCentreX = centreX * cos + centreY * sin;
    return {
      text: line.text,
      box: { left: line.left, top: line.top, right: line.left + line.width, bottom: line.top + line.height },
      x: rotatedCentreX - width / 2,
      y: -centreX * sin + centreY * cos,
      height,
    };
  });

  placed.sort((a, b) => a.y - b.y);

  const rows: RowAccumulator[] = [];
  for (const line of placed) {
    const current = rows[rows.length - 1];
    if (current && Math.abs(line.y - current.y) <= SAME_ROW_TOLERANCE * Math.min(line.height, current.height)) {
      current.members.push(line);
      current.y = mean(current.members.map((member) => member.y));
      current.height = median(current.members.map((member) => member.height));
    } else {
      rows.push({ members: [line], y: line.y, height: line.height });
    }
  }

  return rows.map((row) => {
    const cells = [...row.members].sort((a, b) => a.x - b.x).map((member) => member.text);
    const box: RowBox = {
      left: Math.min(...row.members.map((member) => member.box.left)),
      top: Math.min(...row.members.map((member) => member.box.top)),
      right: Math.max(...row.members.map((member) => member.box.right)),
      bottom: Math.max(...row.members.map((member) => member.box.bottom)),
    };
    return { cells, text: cells.join(' '), origin: { part, box } };
  });
}

/** The same rows, said to come from photo `part` of the scan. */
export function withPart(rows: readonly ReceiptRow[], part: number): ReceiptRow[] {
  return rows.map((row) => (row.origin ? { ...row, origin: { ...row.origin, part } } : row));
}
