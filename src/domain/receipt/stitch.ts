import { toAsciiDigits } from '@/domain/money/money';

import type { ReceiptRow, StitchJoin, StitchResult } from './types';

/** How far back from the end of the upper part an overlap is searched. */
export const MAX_OVERLAP_ROWS = 30;
/** Two rows are the same printed row when their texts are at least this similar. */
const ROW_SIMILARITY = 0.8;
/** A single matching row is not proof: identical rows are common on receipts. */
const MIN_MATCHED_ROWS = 2;
const MIN_MATCH_RATIO = 0.6;
/** Rows shorter than this (separators, stray marks) say nothing about alignment. */
const MIN_INFORMATIVE_LENGTH = 4;

export function normalizeRowText(text: string): string {
  return toAsciiDigits(text)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      current[j] = Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, substitution);
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

/** 1 for identical normalized texts, 0 for nothing in common. */
export function rowSimilarity(a: string, b: string): number {
  const left = normalizeRowText(a);
  const right = normalizeRowText(b);
  const longest = Math.max(left.length, right.length);
  if (longest === 0) return 0;
  return 1 - editDistance(left, right) / longest;
}

/**
 * Letters no receipt we read prints ("šęŘŚ"). Text recognition returns them for a printed row that
 * was cut at the edge of a photo or blurred. A few are legitimate ("Nescafé"), so they only decide
 * between two readings of one row, or mark a line that is full of them.
 */
export function misreadLetters(text: string): number {
  return (text.match(/(?!\p{Script=Bengali})(?![A-Za-z])\p{L}/gu) ?? []).length;
}

/** The row to keep of two readings of the same printed row: `usual`, unless the other is clearly cleaner. */
export function cleanerRow(usual: ReceiptRow, other: ReceiptRow | undefined): ReceiptRow {
  return other !== undefined && misreadLetters(other.text) < misreadLetters(usual.text) ? other : usual;
}

/**
 * One reading of the rows two photos share. Rows near the edge of a photo are the most likely to be
 * cut or blurred, so each photo gives the half away from its edge, unless that reading is garbled
 * and the other is not.
 */
export function mergeSharedRows(upper: readonly ReceiptRow[], lower: readonly ReceiptRow[]): ReceiptRow[] {
  const fromUpper = Math.ceil(upper.length / 2);
  return upper.map((row, index) => {
    const twin = lower[index];
    return index < fromUpper || twin === undefined ? cleanerRow(row, twin) : cleanerRow(twin, row);
  });
}

export interface Alignment {
  /** Index in the upper part that the first row of the lower part lines up with. */
  readonly start: number;
  readonly overlap: number;
  readonly matched: number;
  readonly ratio: number;
}

/** Finds where `lower` repeats the end of `upper`, or null when they share nothing that can be trusted. */
export function findAlignment(upper: readonly ReceiptRow[], lower: readonly ReceiptRow[]): Alignment | null {
  let best: Alignment | null = null;
  const firstStart = Math.max(0, upper.length - MAX_OVERLAP_ROWS);
  for (let start = firstStart; start < upper.length; start++) {
    const overlap = Math.min(upper.length - start, lower.length);
    let informative = 0;
    let matched = 0;
    for (let offset = 0; offset < overlap; offset++) {
      const upperText = upper[start + offset]?.text ?? '';
      const lowerText = lower[offset]?.text ?? '';
      const isInformative =
        normalizeRowText(upperText).length >= MIN_INFORMATIVE_LENGTH ||
        normalizeRowText(lowerText).length >= MIN_INFORMATIVE_LENGTH;
      if (!isInformative) continue;
      informative += 1;
      if (rowSimilarity(upperText, lowerText) >= ROW_SIMILARITY) matched += 1;
    }
    if (matched < MIN_MATCHED_ROWS) continue;
    const ratio = matched / informative;
    if (ratio < MIN_MATCH_RATIO) continue;
    const better =
      best === null ||
      matched > best.matched ||
      (matched === best.matched && ratio > best.ratio) ||
      (matched === best.matched && ratio === best.ratio && overlap < best.overlap);
    if (better) best = { start, overlap, matched, ratio };
  }
  return best;
}

/**
 * Works out the top-to-bottom order of photos from what they have in common, for photos
 * that may arrive in any order (a gallery selection). Photos that overlap nothing keep
 * their given position. Returns indexes into `parts`.
 */
export function orderParts(parts: readonly (readonly ReceiptRow[])[]): number[] {
  const links: { upper: number; lower: number; matched: number }[] = [];
  parts.forEach((upper, upperIndex) => {
    parts.forEach((lower, lowerIndex) => {
      if (upperIndex === lowerIndex) return;
      const alignment = findAlignment(upper, lower);
      // A photo that lies wholly inside another one says nothing about what follows it.
      if (!alignment || upper.length - alignment.start > lower.length) return;
      links.push({ upper: upperIndex, lower: lowerIndex, matched: alignment.matched });
    });
  });
  links.sort((a, b) => b.matched - a.matched || a.upper - b.upper || a.lower - b.lower);

  const next = new Map<number, number>();
  const previous = new Map<number, number>();
  const reaches = (from: number, target: number): boolean => {
    for (let at: number | undefined = from; at !== undefined; at = next.get(at)) {
      if (at === target) return true;
    }
    return false;
  };
  for (const link of links) {
    if (next.has(link.upper) || previous.has(link.lower) || reaches(link.lower, link.upper)) continue;
    next.set(link.upper, link.lower);
    previous.set(link.lower, link.upper);
  }

  const order: number[] = [];
  parts.forEach((_, index) => {
    if (previous.has(index)) return;
    for (let at: number | undefined = index; at !== undefined; at = next.get(at)) {
      order.push(at);
    }
  });
  return order;
}

/**
 * Joins the rows of consecutive photos of one long receipt, top to bottom.
 *
 * Each photo repeats the last few printed rows of the one before it. The repeat is found
 * by comparing row texts, so the photos do not need the same zoom, angle or lighting.
 * When no repeat is found the parts are simply placed one after the other and the join is
 * reported, because a row may then be missing or doubled.
 */
export function stitchRows(parts: readonly (readonly ReceiptRow[])[]): StitchResult {
  const joins: StitchJoin[] = [];
  let rows: ReceiptRow[] = [];
  let hasUpper = false;

  parts.forEach((part, index) => {
    if (!hasUpper) {
      rows = [...part];
      hasUpper = true;
      return;
    }
    const upperPart = index;
    const lowerPart = index + 1;
    const alignment = findAlignment(rows, part);
    if (!alignment) {
      joins.push({ upperPart, lowerPart, status: 'no_overlap', overlapRows: 0 });
      rows = [...rows, ...part];
      return;
    }
    if (rows.length - alignment.start > part.length) {
      // The lower photo shows nothing below what the upper one already covered.
      joins.push({ upperPart, lowerPart, status: 'contained', overlapRows: alignment.overlap });
      return;
    }
    joins.push({ upperPart, lowerPart, status: 'matched', overlapRows: alignment.overlap });
    rows = [
      ...rows.slice(0, alignment.start),
      ...mergeSharedRows(rows.slice(alignment.start), part.slice(0, alignment.overlap)),
      ...part.slice(alignment.overlap),
    ];
  });

  return { rows, joins };
}
