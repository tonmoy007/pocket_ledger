import { currentPeriod, type CategoryBreakdown, type CategoryTotal, type Weekday } from '@/domain/dashboard/dashboard';
import { addDays, daysBetween, makeLocalDate, type LocalDate } from '@/domain/date/local-date';
import type { DateRange, TransactionSummary } from '@/domain/transaction/transaction-query';
import type { TransactionListItem } from '@/domain/transaction/transaction';

/**
 * Weekly, monthly and yearly reports (SRS §6.4). Pure calendar and bucketing rules; the totals come
 * from reviewed SQL over confirmed, non-deleted transactions, in integer poisha.
 */

export const REPORT_PERIODS = ['week', 'month', 'year'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

/** How many periods the trend shows, the selected one last. */
export const TREND_LENGTH: Readonly<Record<ReportPeriod, number>> = { week: 8, month: 6, year: 4 };

/** Every category is listed on the report (the dashboard keeps only the top five); a cap keeps the list finite. */
export const REPORT_CATEGORY_LIMIT = 1000;

/** How many of the period's largest expenses are listed. */
export const LARGEST_LIMIT = 3;

function yearOf(date: LocalDate): number {
  return Number(date.slice(0, 4));
}

function monthOf(date: LocalDate): number {
  return Number(date.slice(5, 7));
}

function firstOfMonth(year: number, month: number): LocalDate {
  // Normalise month overflow (0 → December of the year before, 13 → January after).
  const index = year * 12 + (month - 1);
  const normalizedYear = Math.floor(index / 12);
  const normalizedMonth = index - normalizedYear * 12 + 1;
  const date = makeLocalDate(normalizedYear, normalizedMonth, 1);
  if (date === null) throw new RangeError('Month outside the supported calendar years');
  return date;
}

function yearRange(year: number): DateRange {
  const from = makeLocalDate(year, 1, 1);
  const to = makeLocalDate(year, 12, 31);
  if (from === null || to === null) throw new RangeError('Year outside the supported calendar years');
  return { from, to };
}

/** The whole week, month or year that contains `anchor`, both ends included. */
export function reportRange(period: ReportPeriod, anchor: LocalDate, weekStart: Weekday): DateRange {
  if (period === 'year') return yearRange(yearOf(anchor));
  return currentPeriod(period, anchor, weekStart);
}

/** The period `steps` periods after (negative: before) the one starting at `range.from`. */
export function shiftRange(period: ReportPeriod, range: DateRange, steps: number, weekStart: Weekday): DateRange {
  if (!Number.isInteger(steps)) throw new RangeError('Shift by whole periods only');
  switch (period) {
    case 'week':
      return reportRange('week', addDays(range.from, steps * 7), weekStart);
    case 'month':
      return reportRange('month', firstOfMonth(yearOf(range.from), monthOf(range.from) + steps), weekStart);
    case 'year':
      return yearRange(yearOf(range.from) + steps);
    default: {
      const unknown: never = period;
      throw new RangeError(`Unknown period ${String(unknown)}`);
    }
  }
}

export function contains(range: DateRange, date: LocalDate): boolean {
  return range.from <= date && date <= range.to;
}

/** Later periods hold only future-dated entries, so the user may step forward up to the current one. */
export function canGoForward(range: DateRange, today: LocalDate): boolean {
  return range.to < today;
}

export interface ReportComparison {
  readonly current: DateRange;
  readonly previous: DateRange;
  /**
   * True when the selected period is still running: it is compared from its start to today with the
   * same number of days of the previous period (31 March against 1–28 February). Otherwise the
   * whole period is compared with the whole previous one.
   */
  readonly partial: boolean;
}

export function reportComparison(period: ReportPeriod, range: DateRange, today: LocalDate, weekStart: Weekday): ReportComparison {
  const previous = shiftRange(period, range, -1, weekStart);
  if (!contains(range, today)) return { current: range, previous, partial: false };
  const end = addDays(previous.from, daysBetween(range.from, today));
  return {
    current: { from: range.from, to: today },
    previous: { from: previous.from, to: end > previous.to ? previous.to : end },
    partial: true,
  };
}

/** Days the daily average divides by: up to today in a running period, every day of a past one. */
export function daysCounted(range: DateRange, today: LocalDate): number {
  if (today < range.from) return 0;
  const end = today < range.to ? today : range.to;
  return daysBetween(range.from, end) + 1;
}

/**
 * Average per day in whole poisha, rounded half up, with integer arithmetic only. Display figure:
 * never stored or added to other money.
 */
export function averagePerDay(totalMinor: number, days: number): number {
  if (!Number.isSafeInteger(totalMinor) || totalMinor < 0) throw new RangeError('Total must be a non-negative safe integer');
  if (!Number.isInteger(days) || days <= 0) return 0;
  return Math.floor((2 * totalMinor + days) / (2 * days));
}

/** Totals of one calendar date or month as SQL returns them (`key` is `YYYY-MM-DD` or `YYYY-MM`). */
export interface KeyedTotals {
  readonly key: string;
  readonly incomeMinor: number;
  readonly expenseMinor: number;
}

export type BucketUnit = 'day' | 'month';

export interface Bucket {
  /** First and last date the bar covers. */
  readonly range: DateRange;
  readonly incomeMinor: number;
  readonly expenseMinor: number;
}

export function bucketUnit(period: ReportPeriod): BucketUnit {
  return period === 'year' ? 'month' : 'day';
}

function lookup(rows: readonly KeyedTotals[]): Map<string, KeyedTotals> {
  return new Map(rows.map((row) => [row.key, row]));
}

/** One bar per day (week, month) or per month (year), every bar present even when it is zero. */
export function buckets(period: ReportPeriod, range: DateRange, rows: readonly KeyedTotals[]): Bucket[] {
  const byKey = lookup(rows);
  const result: Bucket[] = [];
  if (bucketUnit(period) === 'day') {
    for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
      const row = byKey.get(date);
      result.push({ range: { from: date, to: date }, incomeMinor: row?.incomeMinor ?? 0, expenseMinor: row?.expenseMinor ?? 0 });
    }
    return result;
  }
  for (let month = 1; month <= 12; month++) {
    const from = firstOfMonth(yearOf(range.from), month);
    const to = addDays(firstOfMonth(yearOf(range.from), month + 1), -1);
    if (to < range.from || from > range.to) continue;
    const row = byKey.get(from.slice(0, 7));
    result.push({ range: { from, to }, incomeMinor: row?.incomeMinor ?? 0, expenseMinor: row?.expenseMinor ?? 0 });
  }
  return result;
}

/** The trend's periods, oldest first, ending with the selected one. */
export function trendRanges(period: ReportPeriod, range: DateRange, weekStart: Weekday): DateRange[] {
  const count = TREND_LENGTH[period];
  return Array.from({ length: count }, (_, index) => shiftRange(period, range, index - (count - 1), weekStart));
}

function safe(value: number): number {
  if (!Number.isSafeInteger(value)) throw new RangeError('Total is outside the safe integer range');
  return value;
}

/**
 * Adds daily (`YYYY-MM-DD`) or monthly (`YYYY-MM`) totals into the given ranges. Monthly keys are
 * only used for whole years, whose ranges start and end on month boundaries.
 */
export function totalsFor(ranges: readonly DateRange[], rows: readonly KeyedTotals[]): Bucket[] {
  return ranges.map((range) => {
    let incomeMinor = 0;
    let expenseMinor = 0;
    for (const row of rows) {
      const from = row.key.length === 7 ? `${row.key}-01` : row.key;
      if (contains(range, from)) {
        incomeMinor += row.incomeMinor;
        expenseMinor += row.expenseMinor;
      }
    }
    return { range, incomeMinor: safe(incomeMinor), expenseMinor: safe(expenseMinor) };
  });
}

export interface ReportSnapshot {
  readonly period: ReportPeriod;
  readonly range: DateRange;
  readonly today: LocalDate;
  /** True when the range holds today. */
  readonly isCurrent: boolean;
  readonly canGoForward: boolean;
  readonly totals: TransactionSummary;
  readonly comparison: ReportComparison & {
    readonly currentTotals: TransactionSummary;
    readonly previousTotals: TransactionSummary;
  };
  readonly unit: BucketUnit;
  readonly buckets: readonly Bucket[];
  readonly trend: readonly Bucket[];
  readonly categories: { readonly expense: CategoryBreakdown; readonly income: CategoryBreakdown };
  /** Expenses by parent group (D-107), largest first; categories with no group come last as `null`. */
  readonly groups: readonly GroupTotal[];
  readonly largest: readonly TransactionListItem[];
  readonly averagePerDayMinor: number;
  readonly daysCounted: number;
  /** False when the ledger has no live transaction at all. */
  readonly hasTransactions: boolean;
}

export interface GroupTotal {
  /** Null for entries with no category or a category outside every group. */
  readonly groupId: string | null;
  readonly name: string | null;
  readonly icon: string | null;
  readonly isDefault: boolean;
  readonly totalMinor: number;
  /** The categories counted, for tap-through; never empty for a real group with spending. */
  readonly categoryIds: readonly string[];
}

/** Sums category totals into their groups (D-107). Integer poisha; shares are for display only. */
export function groupTotals(
  totals: readonly CategoryTotal[],
  groupOf: ReadonlyMap<string, string>,
  groups: readonly { readonly id: string; readonly name: string; readonly icon: string; readonly isDefault: boolean; readonly sortOrder: number }[],
): GroupTotal[] {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const sums = new Map<string | null, { totalMinor: number; categoryIds: string[] }>();
  for (const item of totals) {
    const groupId = item.categoryId === null ? null : groupOf.get(item.categoryId) ?? null;
    const key = groupId !== null && byId.has(groupId) ? groupId : null;
    const entry = sums.get(key) ?? { totalMinor: 0, categoryIds: [] };
    entry.totalMinor += item.totalMinor;
    if (!Number.isSafeInteger(entry.totalMinor)) throw new RangeError('Total is outside the safe integer range');
    if (item.categoryId !== null) entry.categoryIds.push(item.categoryId);
    sums.set(key, entry);
  }
  const order = (id: string | null) => (id === null ? Number.MAX_SAFE_INTEGER : byId.get(id)?.sortOrder ?? 0);
  return [...sums.entries()]
    .filter(([, value]) => value.totalMinor > 0)
    .map(([groupId, value]) => {
      const group = groupId === null ? undefined : byId.get(groupId);
      return {
        groupId,
        name: group?.name ?? null,
        icon: group?.icon ?? null,
        isDefault: group?.isDefault ?? false,
        totalMinor: value.totalMinor,
        categoryIds: [...value.categoryIds].sort(),
      };
    })
    .sort((a, b) => (a.groupId === null ? 1 : b.groupId === null ? -1 : b.totalMinor - a.totalMinor || order(a.groupId) - order(b.groupId)));
}
