import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import {
  balanceFigure,
  breakdown,
  comparisonRanges,
  currentPeriod,
  type BalanceFigure,
  type CategoryBreakdown,
  type ComparisonRanges,
  type DashboardPeriod,
  type Weekday,
} from '@/domain/dashboard/dashboard';
import { toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { spendTrendRanges } from '@/domain/report/report';
import type { Trends } from '@/domain/report/spend-trend';
import type { OpeningBalance } from '@/domain/settings/settings';
import { ALL_TRANSACTIONS, type DateRange, type TransactionSummary } from '@/domain/transaction/transaction-query';
import type { TransactionListItem } from '@/domain/transaction/transaction';
import { systemClock, type Clock } from '@/utils/clock';

import { loadTrends } from './spend-trends';
import { createDerivedCache, type DerivedCache } from './derived-cache';

export const RECENT_LIMIT = 5;
export const TOP_CATEGORY_LIMIT = 5;

export interface DashboardRequest {
  readonly period: DashboardPeriod;
  readonly openingBalance: OpeningBalance | null;
  readonly weekStart: Weekday;
}

/** Everything the Home screen shows, computed from confirmed, non-deleted transactions. */
export interface DashboardSnapshot {
  readonly today: LocalDate;
  readonly balance: BalanceFigure;
  /** Entries dated today, for a quick look on a busy day. */
  readonly todayTotals: TransactionSummary;
  /** The whole week or month, future-dated entries included (SRS §6.1). */
  readonly period: { readonly range: DateRange; readonly totals: TransactionSummary };
  readonly comparison: {
    readonly ranges: ComparisonRanges;
    readonly current: TransactionSummary;
    readonly previous: TransactionSummary;
  };
  /** Expenses in the period by category. */
  readonly categories: CategoryBreakdown;
  /** Each category's own trend (D-290). */
  readonly trends: Trends | null;
  readonly recent: readonly TransactionListItem[];
  /** False when the ledger has no live transaction at all. */
  readonly hasTransactions: boolean;
}

export interface DashboardService {
  load(request: DashboardRequest): Promise<DashboardSnapshot>;
}

function range(from: LocalDate | null, to: LocalDate) {
  return { ...ALL_TRANSACTIONS, from, to };
}

/** The cache key holds every input; the ledger version and the day are checked by the cache. */
export function dashboardCacheKey({ period, openingBalance, weekStart }: DashboardRequest): string {
  const opening = openingBalance === null ? 'none' : `${openingBalance.amountMinor}@${openingBalance.date}`;
  return `home:${period}:${weekStart}:${opening}`;
}

export function createDashboardService(
  db: SqlExecutor,
  clock: Clock = systemClock,
  cache: DerivedCache = createDerivedCache(db, clock),
): DashboardService {
  return {
    load: (request) => cache.get(dashboardCacheKey(request), () => compute(db, clock, request)),
  };
}

async function compute(db: SqlExecutor, clock: Clock, { period, openingBalance, weekStart }: DashboardRequest): Promise<DashboardSnapshot> {
  const repository = createTransactionRepository(db);
  const today = toLocalDate(clock());
  const periodRange = currentPeriod(period, today, weekStart);
  const ranges = comparisonRanges(period, today, weekStart);
  // An opening date after today cannot be saved; if the clock moved back, nothing counts yet.
  const balanceFrom = openingBalance?.date ?? null;
  const [balanceTotals, todayTotals, periodTotals, current, previous, categories, recent, everything, trends] = await Promise.all([
    balanceFrom !== null && balanceFrom > today
      ? Promise.resolve({ count: 0, incomeMinor: 0, expenseMinor: 0 })
      : repository.summarize(range(balanceFrom, today)),
    repository.summarize(range(today, today)),
    repository.summarize(range(periodRange.from, periodRange.to)),
    repository.summarize(range(ranges.current.from, ranges.current.to)),
    repository.summarize(range(ranges.previous.from, ranges.previous.to)),
    repository.expenseByCategory(periodRange),
    repository.listRecent(RECENT_LIMIT),
    repository.hasAny(),
    loadTrends(repository, spendTrendRanges(period, periodRange, today, weekStart)),
  ]);
  return {
    today,
    balance: balanceFigure(openingBalance, balanceTotals),
    todayTotals,
    period: { range: periodRange, totals: periodTotals },
    comparison: { ranges, current, previous },
    categories: breakdown(categories, TOP_CATEGORY_LIMIT),
    trends,
    recent,
    hasTransactions: everything,
  };
}
