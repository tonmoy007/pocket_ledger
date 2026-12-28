import { currentPeriod, type CategoryBreakdown, type CategoryTotal, type Weekday } from '@/domain/dashboard/dashboard';
import { addDays, daysBetween, makeLocalDate, type LocalDate } from '@/domain/date/local-date';
import type { PeriodSums, TrendRanges, Trends } from '@/domain/report/spend-trend';
import type { DateRange, TransactionSummary } from '@/domain/transaction/transaction-query';
import type { TransactionListItem } from '@/domain/transaction/transaction';

/**
 * Weekly, monthly and yearly reports (SRS §6.4). Pure calendar and bucketing rules; the totals come
 * from reviewed SQL over confirmed, non-deleted transactions, in integer poisha.
 */

export const REPORT_PERIODS = ['week', 'month', 'year'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

/** What a report shows: a calendar period, or any first and last day the user picked (D-246). */
export type ReportSpan = ReportPeriod | 'custom';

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

/**
 * The period `steps` periods after (negative: before) the one starting at `range.from`. A custom
 * range moves by its own number of days.
 */
export function shiftRange(period: ReportSpan, range: DateRange, steps: number, weekStart: Weekday): DateRange {
  if (!Number.isInteger(steps)) throw new RangeError('Shift by whole periods only');
  switch (period) {
    case 'week':
      return reportRange('week', addDays(range.from, steps * 7), weekStart);
    case 'month':
      return reportRange('month', firstOfMonth(yearOf(range.from), monthOf(range.from) + steps), weekStart);
    case 'year':
      return yearRange(yearOf(range.from) + steps);
    case 'custom': {
      const days = steps * (daysBetween(range.from, range.to) + 1);
      return { from: addDays(range.from, days), to: addDays(range.to, days) };
    }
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

export function reportComparison(period: ReportSpan, range: DateRange, today: LocalDate, weekStart: Weekday): ReportComparison {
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

export type BucketUnit = 'day' | 'month' | 'year';

/** A custom range draws no more day bars than a month has, and no more month bars than two years. */
const CUSTOM_DAY_BARS = 31;
const CUSTOM_MONTH_BARS = 24;

export interface Bucket {
  /** First and last date the bar covers. */
  readonly range: DateRange;
  readonly incomeMinor: number;
  readonly expenseMinor: number;
}

export function bucketUnit(period: ReportSpan, range: DateRange): BucketUnit {
  if (period !== 'custom') return period === 'year' ? 'month' : 'day';
  if (daysBetween(range.from, range.to) < CUSTOM_DAY_BARS) return 'day';
  const months = (yearOf(range.to) - yearOf(range.from)) * 12 + monthOf(range.to) - monthOf(range.from) + 1;
  return months <= CUSTOM_MONTH_BARS ? 'month' : 'year';
}

function lookup(rows: readonly KeyedTotals[]): Map<string, KeyedTotals> {
  return new Map(rows.map((row) => [row.key, row]));
}

/**
 * One bar per day, month or year (`bucketUnit`), every bar present even when it is zero. A bar at
 * either end covers only the part of its month or year inside the range, like the rows it is given.
 */
export function buckets(period: ReportSpan, range: DateRange, rows: readonly KeyedTotals[]): Bucket[] {
  const unit = bucketUnit(period, range);
  const result: Bucket[] = [];
  if (unit === 'day') {
    const byKey = lookup(rows);
    for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
      const row = byKey.get(date);
      result.push({ range: { from: date, to: date }, incomeMinor: row?.incomeMinor ?? 0, expenseMinor: row?.expenseMinor ?? 0 });
    }
    return result;
  }
  const spans: DateRange[] = [];
  for (let from = range.from; from <= range.to; ) {
    const next = unit === 'month' ? firstOfMonth(yearOf(from), monthOf(from) + 1) : firstOfMonth(yearOf(from) + 1, 1);
    const last = addDays(next, -1);
    spans.push({ from, to: last < range.to ? last : range.to });
    from = next;
  }
  // The key of a monthly row is the month's first day, which can lie before a range that starts mid-month.
  const width = unit === 'month' ? 7 : 4;
  return spans.map((span) => {
    const inside = rows.filter((row) => row.key.slice(0, width) === span.from.slice(0, width));
    return {
      range: span,
      incomeMinor: safe(inside.reduce((sum, row) => sum + row.incomeMinor, 0)),
      expenseMinor: safe(inside.reduce((sum, row) => sum + row.expenseMinor, 0)),
    };
  });
}

/** The trend's periods, oldest first, ending with the selected one. A custom range has no trend. */
export function trendRanges(period: ReportSpan, range: DateRange, weekStart: Weekday): DateRange[] {
  if (period === 'custom') return [];
  const count = TREND_LENGTH[period];
  return Array.from({ length: count }, (_, index) => shiftRange(period, range, index - (count - 1), weekStart));
}

/** The ranges a row's trend is worked out over (D-290). Null for a custom range, which has no periods before it. */
export function spendTrendRanges(period: ReportSpan, range: DateRange, today: LocalDate, weekStart: Weekday): TrendRanges | null {
  if (period === 'custom') return null;
  const { current, previous } = reportComparison(period, range, today, weekStart);
  return { current, before: previous, bars: trendRanges(period, range, weekStart) };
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
  readonly period: ReportSpan;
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
  /** Empty for a custom range. */
  readonly trend: readonly Bucket[];
  readonly categories: { readonly expense: CategoryBreakdown; readonly income: CategoryBreakdown };
  /** Each category's and group's own trend (D-290). Null for a custom range. */
  readonly spendTrends: (Trends & { readonly groups: Readonly<Record<string, PeriodSums>> }) | null;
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
