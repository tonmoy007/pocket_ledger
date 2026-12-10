/** Small integer statistics for bills and income. No floating-point money: results stay integers. */

/** Median of integers, rounded down when the two middle values differ by an odd amount. */
export function medianInt(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('median of nothing');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] as number;
  const low = sorted[mid - 1] as number;
  const high = sorted[mid] as number;
  return low + Math.floor((high - low) / 2);
}

/** Nearest-rank percentile (`p` from 1 to 100) of integers. */
export function percentileInt(values: readonly number[], p: number): number {
  if (values.length === 0) throw new RangeError('percentile of nothing');
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] as number;
}

/** True when `value` is within `percent`% of `reference` (integer arithmetic). */
export function within(value: number, reference: number, percent: number): boolean {
  return Math.abs(value - reference) * 100 <= reference * percent;
}

/** True when the values differ by more than `percent`% of their median. */
export function spreadsMoreThan(values: readonly number[], percent: number): boolean {
  if (values.length < 2) return false;
  const median = medianInt(values);
  return values.some((value) => !within(value, median, percent));
}

/** Interval kinds found in a history, with the starting parameters of SRS §23.3 (method version 1). */
export type IntervalKind = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

const RANGES: readonly (readonly [IntervalKind, number, number])[] = [
  ['weekly', 6, 8],
  ['monthly', 26, 35],
  ['quarterly', 84, 98],
  ['yearly', 350, 380],
];

export function intervalKind(days: number): IntervalKind | null {
  for (const [kind, min, max] of RANGES) if (days >= min && days <= max) return kind;
  return null;
}

/**
 * The interval kind most gaps share, when at least two gaps and three quarters of them share it.
 * Returns how many gaps fit, for the confidence.
 */
export function steadyInterval(gaps: readonly number[]): { kind: IntervalKind; fitting: number } | null {
  if (gaps.length < 2) return null;
  const counts = new Map<IntervalKind, number>();
  for (const gap of gaps) {
    const kind = intervalKind(gap);
    if (kind !== null) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  let best: { kind: IntervalKind; fitting: number } | null = null;
  for (const [kind, fitting] of counts) if (best === null || fitting > best.fitting) best = { kind, fitting };
  if (best === null || best.fitting < 2 || best.fitting * 4 < gaps.length * 3) return null;
  return best;
}
