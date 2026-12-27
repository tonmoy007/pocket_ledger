import { toAsciiDigits } from '@/domain/money/money';

import type { ReceiptRow, StitchJoin, StitchResult } from './types';

/** Rows searched back from the end of the upper part, beyond the number of rows on the lower one. */
const EXTRA_SEARCH_ROWS = 12;
/** Two rows are the same printed row when their texts are at least this similar. */
const ROW_SIMILARITY = 0.8;
/** Between this and `ROW_SIMILARITY` two rows are probably the same one, read badly: half as much proof. */
const PROBABLE_SIMILARITY = 0.62;
/** A single matching row is not proof: identical rows are common on receipts. */
const MIN_MATCHED_ROWS = 2;
const MIN_MATCH_RATIO = 0.6;
/** Rows shorter than this (separators, stray marks) say nothing about alignment. */
const MIN_INFORMATIVE_LENGTH = 4;
/** With fewer letters a row is judged by its numbers. */
const MIN_NAME_LETTERS = 5;
/** Words on this many rows of one part ("Act. MRP=") are printed on every item and identify none. */
const REPEATED_WORDS = 3;

/** What the best path through both parts gains or pays for each step. */
const PROBABLE_SCORE = 0.4;
const DIFFERENT_ROW_COST = 0.4;
const SKIPPED_ROW_COST = 0.45;
const SKIPPED_MARK_COST = 0.05;
/** A row against a separator or a garbled one. Less than skipping it, so it still counts as shared. */
const UNREADABLE_ROW_COST = 0.04;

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

/**
 * Whether the numbers of a weighed or counted row prove each other: quantity × price is the amount,
 * before or after the discount. Null for a row without a quantity of three or four decimals.
 */
function numbersAgree(text: string): boolean | null {
  const tokens = toAsciiDigits(text).replace(/,(?=\d{3}(?!\d))/g, '').split(/\s+/);
  const at = tokens.findIndex((token, index) => /^\d{1,4}\.\d{3,4}$/.test(token) && /^\d+\.\d{2}$/.test(tokens[index + 1] ?? ''));
  if (at < 0) return null;
  const minor = (token: string | undefined) => (token !== undefined && /^\d+\.\d{2}$/.test(token) ? Number(token.replace('.', '')) : null);
  const [whole = '', decimals = ''] = (tokens[at] ?? '').split('.');
  const product = Math.round((Number(whole + decimals.padEnd(4, '0')) * (minor(tokens[at + 1]) ?? 0)) / 10_000);
  const rest = tokens.slice(at + 2);
  const amount = minor(rest[rest.length - 1]);
  const discount = rest.length === 2 ? minor(rest[0]) : 0;
  if (product === 0 || amount === null || discount === null || rest.length > 2) return false;
  return amount === product || amount === product - discount;
}

/** True when another photo of the same row may read it better. */
export function isDoubtful(row: ReceiptRow): boolean {
  return misreadLetters(row.text) > 0 || numbersAgree(row.text) === false;
}

/**
 * The row to keep of two readings of the same printed row: `usual`, unless only the other one's
 * numbers prove each other or it is clearly cleaner.
 */
export function cleanerRow(usual: ReceiptRow, other: ReceiptRow | undefined): ReceiptRow {
  if (other !== undefined) {
    const [here, there] = [numbersAgree(usual.text) === true, numbersAgree(other.text) === true];
    if (here !== there) return there ? other : usual;
  }
  return other !== undefined && misreadLetters(other.text) < misreadLetters(usual.text) ? other : usual;
}

/**
 * One reading of the rows two photos share. Rows near the edge of a photo are the most likely to be
 * cut or blurred, so each photo gives the half away from its edge, unless that reading is garbled
 * and the other is not.
 */
export function mergeSharedRows(upper: readonly ReceiptRow[], lower: readonly ReceiptRow[]): ReceiptRow[] {
  return upper.map((row, index) => pickReading(row, lower[index], index < Math.ceil(upper.length / 2)));
}

function pickReading(upper: ReceiptRow, lower: ReceiptRow | undefined, preferUpper: boolean): ReceiptRow {
  return preferUpper || lower === undefined ? cleanerRow(upper, lower) : cleanerRow(lower, upper);
}

/** One step down the shared rows: the same printed row on both photos, or a row only one of them has. */
interface SharedStep {
  readonly upper: number | null;
  readonly lower: number | null;
}

export interface Alignment {
  /** Index in the upper part that the first row of the lower part lines up with. */
  readonly start: number;
  /** Rows of the upper part that the lower part shows again. */
  readonly overlap: number;
  /** Rows of the lower part up to the end of the overlap; the rest is new. */
  readonly lowerOverlap: number;
  readonly matched: number;
  readonly ratio: number;
  readonly steps: readonly SharedStep[];
}

interface ComparableRow {
  readonly text: string;
  readonly letters: string;
  /** Amounts with decimals, without zeros such as an empty discount. */
  readonly amounts: ReadonlySet<string>;
  readonly isInformative: boolean;
  /** Its words stand on several rows of this part. */
  readonly isRepeated: boolean;
}

function comparable(rows: readonly ReceiptRow[]): ComparableRow[] {
  const seen = new Map<string, number>();
  const all = rows.map((row) => {
    const text = normalizeRowText(row.text);
    const letters = text.replace(/[^a-z]/g, '');
    seen.set(letters, (seen.get(letters) ?? 0) + 1);
    const amounts = new Set((toAsciiDigits(row.text).match(/\d[\d,]*\.\d{2,}/g) ?? []).map((amount) => amount.replace(/,/g, '')).filter((amount) => /[1-9]/.test(amount)));
    return { text, letters, amounts };
  });
  return all.map((row) => ({
    ...row,
    isInformative: row.text.length >= MIN_INFORMATIVE_LENGTH,
    isRepeated: (seen.get(row.letters) ?? 0) >= REPEATED_WORDS,
  }));
}

/** At most how similar two texts can be, from the characters they use. Cheap, to skip most comparisons. */
function similarityLimit(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  if (Math.min(a.length, b.length) / longest < PROBABLE_SIMILARITY) return 0;
  const counts = new Map<string, number>();
  for (const letter of a) counts.set(letter, (counts.get(letter) ?? 0) + 1);
  let shared = 0;
  for (const letter of b) {
    const left = counts.get(letter) ?? 0;
    if (left === 0) continue;
    counts.set(letter, left - 1);
    shared += 1;
  }
  return shared / longest;
}

type RowMatch = 'same' | 'probable' | 'unclear' | 'unreadable' | 'different';

function matchRows(a: ComparableRow, b: ComparableRow): RowMatch {
  if (!a.isInformative && !b.isInformative) return 'unclear';
  if (!a.isInformative || !b.isInformative) return 'unreadable';
  if (similarityLimit(a.text, b.text) < PROBABLE_SIMILARITY) return 'different';
  const likeness = 1 - editDistance(a.text, b.text) / Math.max(a.text.length, b.text.length);
  if (likeness < PROBABLE_SIMILARITY) return 'different';
  const sharesAmount = [...a.amounts].some((amount) => b.amounts.has(amount));
  const isNamed = a.letters.length >= MIN_NAME_LETTERS && b.letters.length >= MIN_NAME_LETTERS;
  if (isNamed && !(a.isRepeated && b.isRepeated)) {
    // Two items with the same quantity and price are alike in every other character.
    const names = 1 - editDistance(a.letters, b.letters) / Math.max(a.letters.length, b.letters.length);
    if (names < PROBABLE_SIMILARITY) return 'different';
    return likeness >= ROW_SIMILARITY ? 'same' : 'probable';
  }
  // Rows of numbers look alike on every item, so an amount has to agree.
  if (a.amounts.size > 0 && b.amounts.size > 0 && !sharesAmount) return 'unclear';
  return likeness >= ROW_SIMILARITY ? 'same' : 'unclear';
}

const MATCH_SCORE: Readonly<Record<RowMatch, number>> = { same: 1, probable: PROBABLE_SCORE, unclear: 0, unreadable: -UNREADABLE_ROW_COST, different: -DIFFERENT_ROW_COST };

/**
 * Finds where `lower` repeats rows of `upper`, or null when they share nothing that can be trusted.
 *
 * The best path through both is looked for, from the top of the lower part to the end of either
 * one. A row that only one photo has, because the other split it in two or missed it, is stepped
 * over instead of breaking the match of everything below it.
 */
export function findAlignment(upper: readonly ReceiptRow[], lower: readonly ReceiptRow[]): Alignment | null {
  if (upper.length === 0 || lower.length === 0) return null;
  const reach = lower.length + Math.max(EXTRA_SEARCH_ROWS, Math.ceil(lower.length / 4));
  const from = Math.max(0, upper.length - reach);
  // Most often the lower photo goes on where the upper one ends; only otherwise is the rest looked at.
  return alignFrom(upper, lower, from) ?? (from > 0 ? alignFrom(upper, lower, 0) : null);
}

function alignFrom(upperRows: readonly ReceiptRow[], lowerRows: readonly ReceiptRow[], from: number): Alignment | null {
  const upper = comparable(upperRows.slice(from));
  const lower = comparable(lowerRows);
  const width = lower.length + 1;
  const skip = (row: ComparableRow | undefined) => (row?.isInformative ? SKIPPED_ROW_COST : SKIPPED_MARK_COST);
  const matches: RowMatch[] = [];
  /** Best score of a path that ends just before upper row `u` and lower row `l`. */
  const scores: number[] = new Array<number>((upper.length + 1) * width).fill(0);
  const moves: ('start' | 'both' | 'upper' | 'lower')[] = new Array<'start'>(scores.length).fill('start');
  for (let u = 0; u <= upper.length; u++) {
    for (let l = 1; l <= lower.length; l++) {
      const at = u * width + l;
      let best = (scores[at - 1] ?? 0) - skip(lower[l - 1]);
      let move: 'both' | 'upper' | 'lower' = 'lower';
      if (u > 0) {
        const a = upper[u - 1];
        const b = lower[l - 1];
        const match = a && b ? matchRows(a, b) : 'different';
        matches[at] = match;
        const both = (scores[at - width - 1] ?? 0) + MATCH_SCORE[match];
        if (both >= best) {
          best = both;
          move = 'both';
        }
        const over = (scores[at - width] ?? 0) - skip(a);
        if (over > best) {
          best = over;
          move = 'upper';
        }
      }
      scores[at] = best;
      moves[at] = move;
    }
  }

  let best: Alignment | null = null;
  let bestScore = 0;
  const consider = (u: number, l: number) => {
    const score = scores[u * width + l] ?? 0;
    if (score <= bestScore) return;
    const steps: SharedStep[] = [];
    let matched = 0;
    let informative = 0;
    let [atUpper, atLower] = [u, l];
    while (atLower > 0) {
      const at = atUpper * width + atLower;
      const move = moves[at];
      if (move === 'both') {
        const match = matches[at];
        if (match === 'same') matched += 1;
        if (match === 'probable') matched += 0.5;
        if (match !== 'unclear') informative += 1;
        steps.unshift({ upper: --atUpper + from, lower: --atLower });
      } else if (move === 'upper') {
        steps.unshift({ upper: --atUpper + from, lower: null });
        if (upper[atUpper]?.isInformative) informative += 1;
      } else {
        steps.unshift({ upper: null, lower: --atLower });
        if (lower[atLower]?.isInformative) informative += 1;
      }
    }
    if (matched < MIN_MATCHED_ROWS || matched / informative < MIN_MATCH_RATIO) return;
    bestScore = score;
    best = { start: atUpper + from, overlap: u - atUpper, lowerOverlap: l, matched, ratio: matched / informative, steps };
  };
  // Shorter overlaps first: of two that are equally good the shorter one drops fewer rows.
  for (let l = 1; l <= lower.length; l++) consider(upper.length, l);
  for (let u = upper.length - 1; u >= 1; u--) consider(u, lower.length);
  return best;
}

/** The upper part with everything the lower one adds below it. */
export function joinRows(upper: readonly ReceiptRow[], lower: readonly ReceiptRow[], alignment: Alignment): ReceiptRow[] {
  const { steps, start, overlap, lowerOverlap } = alignment;
  const isPair = (step: SharedStep | undefined) => step !== undefined && step.upper !== null && step.lower !== null;
  const firstPair = steps.findIndex(isPair);
  const lastPair = steps.length - 1 - [...steps].reverse().findIndex(isPair);
  const shared: ReceiptRow[] = [];
  steps.forEach((step, index) => {
    const above = step.upper === null ? undefined : upper[step.upper];
    const below = step.lower === null ? undefined : lower[step.lower];
    if (above && below) {
      shared.push(pickReading(above, below, index < Math.ceil(steps.length / 2)));
      return;
    }
    const row = above ?? below;
    if (!row) return;
    // The top row of the lower photo or the bottom row of the upper one, cut by the photo's edge.
    if ((below && index < firstPair && start > 0) || (above && index > lastPair && lowerOverlap < lower.length)) return;
    // Half of a row that the other photo shows whole.
    const text = normalizeRowText(row.text);
    const isPart = [steps[index - 1], steps[index + 1]].some((beside) => {
      const other = above ? (beside?.lower == null ? undefined : lower[beside.lower]) : beside?.upper == null ? undefined : upper[beside.upper];
      return other !== undefined && normalizeRowText(other.text).includes(text);
    });
    if (!isPart) shared.push(row);
  });
  return [...upper.slice(0, start), ...shared, ...upper.slice(start + overlap), ...lower.slice(lowerOverlap)];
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
      if (!alignment || alignment.lowerOverlap === lower.length) return;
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
    // Contained: the lower photo shows nothing below what the upper one already covered.
    const status = alignment.lowerOverlap === part.length && alignment.start + alignment.overlap < rows.length ? 'contained' : 'matched';
    joins.push({ upperPart, lowerPart, status, overlapRows: alignment.overlap });
    if (status === 'matched') rows = joinRows(rows, part, alignment);
  });

  return { rows, joins };
}
