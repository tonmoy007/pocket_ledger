import type { CategoryTotal } from '@/domain/dashboard/dashboard';
import type { DateRange } from '@/domain/transaction/transaction-query';

/**
 * How one category, group or item moved over time (D-290): the days so far against the same days of
 * the period before, and one bar for each of the last few periods. Integer poisha; pure rules, the
 * sums come from reviewed SQL.
 */
export interface TrendRanges {
  /** The days compared: up to today in a running period, all of a past one. */
  readonly current: DateRange;
  readonly before: DateRange;
  /** Oldest first, the period being shown last. */
  readonly bars: readonly DateRange[];
}

export interface PeriodSums {
  readonly currentMinor: number;
  readonly beforeMinor: number;
  readonly bars: readonly number[];
}

export interface Trends {
  readonly ranges: TrendRanges;
  /** By category id, or `NO_CATEGORY`. A plain record, so it can be cached. */
  readonly expense: Readonly<Record<string, PeriodSums>>;
  readonly income: Readonly<Record<string, PeriodSums>>;
}

/** The key of entries without a category. */
export const NO_CATEGORY = 'none';

/** The ranges in the order the sums are asked for. */
export function rangeList({ current, before, bars }: TrendRanges): DateRange[] {
  return [current, before, ...bars];
}

export function toPeriodSums(sums: readonly number[]): PeriodSums {
  const [currentMinor = 0, beforeMinor = 0, ...bars] = sums;
  return { currentMinor, beforeMinor, bars };
}

function safe(value: number): number {
  if (!Number.isSafeInteger(value)) throw new RangeError('Total is outside the safe integer range');
  return value;
}

/** Several rows as one, such as the categories of a group or everything behind "Other". */
export function addSums(rows: readonly PeriodSums[], bars: number): PeriodSums {
  return {
    currentMinor: safe(rows.reduce((sum, row) => sum + row.currentMinor, 0)),
    beforeMinor: safe(rows.reduce((sum, row) => sum + row.beforeMinor, 0)),
    bars: Array.from({ length: bars }, (_, index) => safe(rows.reduce((sum, row) => sum + (row.bars[index] ?? 0), 0))),
  };
}

/** Whether anything at all lies before the period shown. Without it, "New" on every row says nothing. */
export function hasPast(rows: Iterable<PeriodSums>): boolean {
  for (const row of rows) if (row.beforeMinor > 0 || row.bars.slice(0, -1).some((bar) => bar > 0)) return true;
  return false;
}

export type Change =
  | { readonly kind: 'same' }
  | { readonly kind: 'new' }
  | { readonly kind: 'percent'; readonly up: boolean; readonly percent: number }
  /** Too little before for a percent to mean anything. Always more than before. */
  | { readonly kind: 'amount'; readonly minor: number };

/** Up to this many percent either way reads as the same. */
const SAME_PERCENT = 5;
/** Past this many times as much, the difference in money says more than a percent. */
const MAX_TIMES = 3;

/** Null when the days compared hold nothing on either side, such as a bill dated later this month. */
export function changeOf({ currentMinor, beforeMinor, bars }: PeriodSums): Change | null {
  const difference = currentMinor - beforeMinor;
  if (beforeMinor <= 0) {
    if (currentMinor <= 0) return null;
    return bars.slice(0, -1).some((bar) => bar > 0) ? { kind: 'amount', minor: difference } : { kind: 'new' };
  }
  if (Math.abs(difference) * 100 <= beforeMinor * SAME_PERCENT) return { kind: 'same' };
  if (currentMinor > beforeMinor * MAX_TIMES) return { kind: 'amount', minor: difference };
  return { kind: 'percent', up: difference > 0, percent: Math.round((Math.abs(difference) / beforeMinor) * 100) };
}

/**
 * The rows of Home's card: `limit` at most, "Other" included, so the tabs do not make the card taller.
 */
export function homeShares(
  breakdown: { readonly top: readonly CategoryTotal[]; readonly otherMinor: number },
  limit: number,
): { readonly rows: readonly CategoryTotal[]; readonly otherMinor: number } {
  if (breakdown.otherMinor <= 0 && breakdown.top.length <= limit) return { rows: breakdown.top, otherMinor: 0 };
  const rows = breakdown.top.slice(0, limit - 1);
  return { rows, otherMinor: safe(breakdown.top.slice(rows.length).reduce((sum, row) => sum + row.totalMinor, breakdown.otherMinor)) };
}

/** The trend of every category that has no row of its own. */
export function restSums(sums: Readonly<Record<string, PeriodSums>>, shown: readonly (string | null)[], bars: number): PeriodSums {
  const own = new Set(shown.map((id) => id ?? NO_CATEGORY));
  return addSums(Object.entries(sums).flatMap(([key, value]) => (own.has(key) ? [] : [value])), bars);
}

/** The trend of each group, with the categories that were only used in earlier periods. */
export function groupSums(sums: Readonly<Record<string, PeriodSums>>, groupOf: ReadonlyMap<string, string>, groupIds: ReadonlySet<string>, bars: number): Record<string, PeriodSums> {
  const byGroup = new Map<string, PeriodSums[]>();
  for (const [categoryId, value] of Object.entries(sums)) {
    const groupId = groupOf.get(categoryId);
    const key = groupId !== undefined && groupIds.has(groupId) ? groupId : NO_CATEGORY;
    byGroup.set(key, [...(byGroup.get(key) ?? []), value]);
  }
  return Object.fromEntries([...byGroup].map(([key, rows]) => [key, addSums(rows, bars)]));
}
