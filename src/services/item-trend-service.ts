import { createShoppingRepository } from '@/db/repositories/shopping-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import type { Weekday } from '@/domain/dashboard/dashboard';
import { toLocalDate } from '@/domain/date/local-date';
import { spendTrendRanges, type ReportSpan } from '@/domain/report/report';
import { rangeList, type TrendRanges } from '@/domain/report/spend-trend';
import { explainedSpending } from '@/domain/shopping/item-report';
import { itemTrendRows, type ItemTrendRow } from '@/domain/shopping/item-trend';
import { ALL_TRANSACTIONS, type DateRange } from '@/domain/transaction/transaction-query';
import { systemClock, type Clock } from '@/utils/clock';

import { createDerivedCache, type DerivedCache } from './derived-cache';

export interface ItemTrendRequest {
  readonly period: ReportSpan;
  readonly range: DateRange;
  readonly weekStart: Weekday;
}

export interface ItemTrends {
  /** Null for a custom range. */
  readonly ranges: TrendRanges | null;
  readonly rows: readonly ItemTrendRow[];
  /** False when no item was bought in any earlier period shown. */
  readonly hasPast: boolean;
  /** How much of the period's spending its lines explain, never more than was paid. */
  readonly coveredMinor: number;
  readonly spentMinor: number;
}

export interface ItemTrendService {
  load(request: ItemTrendRequest): Promise<ItemTrends>;
}

/** The Items tab of "Where your money went" (D-291). Cached per ledger version and day (D-53). */
export function createItemTrendService(db: SqlExecutor, clock: Clock = systemClock, cache: DerivedCache = createDerivedCache(db, clock)): ItemTrendService {
  return {
    load: (request) => cache.get(`items:${request.period}:${request.range.from}:${request.range.to}:${request.weekStart}`, () => compute(db, clock, request)),
  };
}

async function compute(db: SqlExecutor, clock: Clock, { period, range, weekStart }: ItemTrendRequest): Promise<ItemTrends> {
  const shopping = createShoppingRepository(db);
  const ranges = spendTrendRanges(period, range, toLocalDate(clock()), weekStart);
  const from = ranges === null ? range.from : rangeList(ranges).reduce((first, part) => (part.from < first ? part.from : first), range.from);
  const [lines, answers, entries, totals] = await Promise.all([
    shopping.boughtLines({ from, to: range.to }),
    shopping.receiptNames(),
    shopping.listedEntries(range),
    createTransactionRepository(db).summarize({ ...ALL_TRANSACTIONS, from: range.from, to: range.to }),
  ]);
  const priced = new Map<string, number>();
  for (const line of lines) if (line.boughtOn >= range.from) priced.set(line.receiptId, (priced.get(line.receiptId) ?? 0) + line.totalMinor);
  return {
    ranges,
    rows: itemTrendRows(lines, answers, range, ranges),
    hasPast: ranges !== null && lines.some((line) => line.boughtOn < range.from),
    coveredMinor: explainedSpending(entries, priced).explainedMinor,
    spentMinor: totals.expenseMinor,
  };
}
