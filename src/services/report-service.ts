import { createLineCategoryRepository } from '@/db/repositories/line-category-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { breakdown, type Weekday } from '@/domain/dashboard/dashboard';
import { isValidLocalDate, toLocalDate, type LocalDate } from '@/domain/date/local-date';
import {
  LARGEST_LIMIT,
  REPORT_CATEGORY_LIMIT,
  averagePerDay,
  bucketUnit,
  buckets,
  canGoForward,
  contains,
  daysCounted,
  groupTotals,
  reportComparison,
  reportRange,
  spendTrendRanges,
  totalsFor,
  trendRanges,
  type ReportPeriod,
  type ReportSpan,
  type ReportSnapshot,
} from '@/domain/report/report';
import { groupSums } from '@/domain/report/spend-trend';
import { ALL_TRANSACTIONS, type DateRange, type TransactionQuery } from '@/domain/transaction/transaction-query';
import { systemClock, type Clock } from '@/utils/clock';

import { loadTrends } from './spend-trends';
import { createDerivedCache, type DerivedCache } from './derived-cache';

export type ReportRequest =
  | {
      readonly period: ReportPeriod;
      /** Any date inside the period to show; today when null. */
      readonly anchor: LocalDate | null;
      readonly weekStart: Weekday;
    }
  | {
      readonly period: 'custom';
      /** First and last day, both included. */
      readonly range: DateRange;
      readonly weekStart: Weekday;
    };

export interface ReportService {
  load(request: ReportRequest): Promise<ReportSnapshot>;
}

function query(range: DateRange): TransactionQuery {
  return { ...ALL_TRANSACTIONS, from: range.from, to: range.to };
}

/**
 * Weekly, monthly and yearly reports (SRS §6.4) from confirmed, non-deleted transactions, in integer
 * poisha. Cached per ledger version and day (D-53), like Home.
 */
export function createReportService(
  db: SqlExecutor,
  clock: Clock = systemClock,
  cache: DerivedCache = createDerivedCache(db, clock),
): ReportService {
  return {
    async load(request) {
      const today = toLocalDate(clock());
      const { weekStart } = request;
      if (request.period === 'custom') {
        const { from, to } = request.range;
        if (!isValidLocalDate(from) || !isValidLocalDate(to) || from > to) throw new RangeError('The report range is not a pair of calendar dates in order');
        return cache.get(`report:custom:${from}:${to}`, () => compute(db, today, 'custom', { from, to }, weekStart));
      }
      const { period, anchor } = request;
      if (anchor !== null && !isValidLocalDate(anchor)) throw new RangeError('The report anchor is not a calendar date');
      const range = reportRange(period, anchor ?? today, weekStart);
      return cache.get(`report:${period}:${range.from}:${weekStart}`, () => compute(db, today, period, range, weekStart));
    },
  };
}

async function compute(db: SqlExecutor, today: LocalDate, period: ReportSpan, range: DateRange, weekStart: Weekday): Promise<ReportSnapshot> {
  const repository = createTransactionRepository(db);
  const comparison = reportComparison(period, range, today, weekStart);
  const trend = trendRanges(period, range, weekStart);
  const trendSpan: DateRange = { from: trend[0]?.from ?? range.from, to: range.to };
  const unit = bucketUnit(period, range);
  const perBucket = unit === 'day' ? repository.dailyTotals(range) : repository.monthlyTotals(range);
  // Weeks and months trend over a few weeks or months: daily rows are few. Years use monthly rows.
  const perTrend = trend.length === 0 ? [] : period === 'year' ? repository.monthlyTotals(trendSpan) : repository.dailyTotals(trendSpan);
  const lines = createLineCategoryRepository(db);
  const [totals, currentTotals, previousTotals, bucketRows, trendRows, expense, income, largest, hasTransactions, groupOf, groups, trends] = await Promise.all([
    repository.summarize(query(range)),
    repository.summarize(query(comparison.current)),
    repository.summarize(query(comparison.previous)),
    perBucket,
    perTrend,
    repository.totalsByCategory(range, 'expense'),
    repository.totalsByCategory(range, 'income'),
    repository.largest(range, 'expense', LARGEST_LIMIT),
    repository.hasAny(),
    lines.categoryGroups(),
    lines.listGroups(),
    loadTrends(repository, spendTrendRanges(period, range, today, weekStart)),
  ]);
  const days = daysCounted(range, today);
  return {
    period,
    range,
    today,
    isCurrent: contains(range, today),
    canGoForward: canGoForward(range, today),
    totals,
    comparison: { ...comparison, currentTotals, previousTotals },
    unit,
    buckets: buckets(period, range, bucketRows),
    trend: totalsFor(trend, trendRows),
    categories: {
      expense: breakdown(expense, REPORT_CATEGORY_LIMIT),
      income: breakdown(income, REPORT_CATEGORY_LIMIT),
    },
    spendTrends:
      trends === null ? null : { ...trends, groups: groupSums(trends.expense, groupOf, new Set(groups.map((group) => group.id)), trends.ranges.bars.length) },
    groups: groupTotals(expense, groupOf, groups),
    largest,
    // Spending so far over the days so far: a past period uses all its days, a running one stops at today.
    averagePerDayMinor: averagePerDay(currentTotals.expenseMinor, days),
    daysCounted: days,
    hasTransactions,
  };
}
