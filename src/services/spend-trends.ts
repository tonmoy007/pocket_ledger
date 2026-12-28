import type { TransactionRepository } from '@/db/repositories/transaction-repository';
import type { TransactionType } from '@/domain/transaction/transaction';
import { NO_CATEGORY, rangeList, toPeriodSums, type PeriodSums, type TrendRanges, type Trends } from '@/domain/report/spend-trend';

/** The trend of every category (D-290). One small query per range, so none of them reads years at once. */
export async function loadTrends(repository: TransactionRepository, ranges: TrendRanges | null): Promise<Trends | null> {
  if (ranges === null) return null;
  const perRange = await Promise.all(rangeList(ranges).map((range) => repository.categorySums(range)));
  const sums: Record<TransactionType, Record<string, number[]>> = { expense: {}, income: {} };
  perRange.forEach((rows, index) => {
    for (const { type, categoryId, totalMinor } of rows) (sums[type][categoryId ?? NO_CATEGORY] ??= perRange.map(() => 0))[index] = totalMinor;
  });
  const trendsOf = (type: TransactionType): Record<string, PeriodSums> => Object.fromEntries(Object.entries(sums[type]).map(([key, own]) => [key, toPeriodSums(own)]));
  return { ranges, expense: trendsOf('expense'), income: trendsOf('income') };
}
