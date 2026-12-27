import { configureConnection, initializeSchema } from '@/db/bootstrap';
import type { ManualEntryInput } from '@/domain/transaction/manual-entry';
import { createReportService, type ReportRequest } from '@/services/report-service';
import { createTransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

// Wednesday 9 December 2026.
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const clock = () => NOW;

describe('report service', () => {
  let db: TestDatabase;
  let ids: number;

  async function add(type: 'income' | 'expense', amountMinor: number, transactionDate: string, categoryId?: string) {
    const entry: ManualEntryInput = {
      id: `id-${String(++ids).padStart(3, '0')}`,
      type,
      amountMinor,
      categoryId: categoryId ?? (type === 'income' ? 'cat_salary' : 'cat_food'),
      transactionDate,
      merchant: `Payee ${ids}`,
      description: null,
      notes: null,
    };
    await createTransactionService({ db: db.executor, newId: () => `log-${String(++ids)}`, clock }).addManual(entry);
    return entry.id;
  }

  const load = (overrides: Partial<Extract<ReportRequest, { anchor: unknown }>> = {}) =>
    createReportService(db.executor, clock).load({ period: 'month', anchor: null, weekStart: 0, ...overrides });

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    ids = 0;
  });

  afterEach(() => db.close());

  it('reports an empty ledger with zero bars and no categories', async () => {
    const report = await load();
    expect(report.hasTransactions).toBe(false);
    expect(report.totals).toEqual({ count: 0, incomeMinor: 0, expenseMinor: 0 });
    expect(report.buckets).toHaveLength(31);
    expect(report.buckets.every((bucket) => bucket.expenseMinor === 0 && bucket.incomeMinor === 0)).toBe(true);
    expect(report.categories.expense.top).toEqual([]);
    expect(report.largest).toEqual([]);
    expect(report.averagePerDayMinor).toBe(0);
  });

  describe('with entries', () => {
    beforeEach(async () => {
      await add('expense', 100_000, '2026-11-03', 'cat_transportation');
      await add('expense', 999_999, '2026-11-20');
      await add('income', 6_000_000, '2026-11-25');
      await add('income', 8_000_000, '2026-12-01');
      await add('expense', 250_050, '2026-12-02', 'cat_food');
      await add('expense', 30_000, '2026-12-08', 'cat_transportation');
      await add('expense', 20_000, '2026-12-08', 'cat_food');
      await add('expense', 70_000, '2026-12-15', 'cat_utilities'); // future-dated, this month
      await add('income', 150_000, '2026-12-20', 'cat_freelance'); // future-dated
      await add('expense', 40_000, '2025-12-10'); // last year
      const deleted = await add('expense', 123_456_789, '2026-12-09');
      await db.executor.run('UPDATE transactions SET deleted_at = ? WHERE id = ?', [NOW.toISOString(), deleted]);
    });

    it('totals the whole month, future-dated entries included, deleted ones left out', async () => {
      const report = await load();
      expect(report.range).toEqual({ from: '2026-12-01', to: '2026-12-31' });
      expect(report.isCurrent).toBe(true);
      expect(report.canGoForward).toBe(false);
      expect(report.totals).toEqual({ count: 6, incomeMinor: 8_150_000, expenseMinor: 370_050 });
    });

    it('draws one bar per day whose figures add up to the totals', async () => {
      const report = await load();
      expect(report.unit).toBe('day');
      expect(report.buckets).toHaveLength(31);
      expect(report.buckets.find((bucket) => bucket.range.from === '2026-12-08')).toEqual({
        range: { from: '2026-12-08', to: '2026-12-08' },
        incomeMinor: 0,
        expenseMinor: 50_000,
      });
      expect(report.buckets.reduce((sum, bucket) => sum + bucket.expenseMinor, 0)).toBe(report.totals.expenseMinor);
      expect(report.buckets.reduce((sum, bucket) => sum + bucket.incomeMinor, 0)).toBe(report.totals.incomeMinor);
    });

    it('compares the days so far with the same days of last month and averages over them', async () => {
      const report = await load();
      expect(report.comparison.partial).toBe(true);
      expect(report.comparison.previous).toEqual({ from: '2026-11-01', to: '2026-11-09' });
      expect(report.comparison.currentTotals.expenseMinor).toBe(300_050);
      expect(report.comparison.previousTotals.expenseMinor).toBe(100_000);
      expect(report.daysCounted).toBe(9);
      // 3,000.50 taka over 9 days = 333.3888… taka, rounded to whole poisha.
      expect(report.averagePerDayMinor).toBe(33_339);
    });

    it('compares a finished month with the whole month before', async () => {
      const report = await load({ anchor: '2026-11-15' });
      expect(report.isCurrent).toBe(false);
      expect(report.canGoForward).toBe(true);
      expect(report.comparison.partial).toBe(false);
      expect(report.totals).toEqual({ count: 3, incomeMinor: 6_000_000, expenseMinor: 1_099_999 });
      expect(report.daysCounted).toBe(30);
      expect(report.averagePerDayMinor).toBe(36_667);
    });

    it('lists every category by type, largest first', async () => {
      const report = await load();
      expect(report.categories.expense.top.map((item) => [item.categoryId, item.totalMinor])).toEqual([
        ['cat_food', 270_050],
        ['cat_utilities', 70_000],
        ['cat_transportation', 30_000],
      ]);
      expect(report.categories.expense.totalMinor).toBe(370_050);
      expect(report.categories.income.top.map((item) => [item.categoryId, item.totalMinor])).toEqual([
        ['cat_salary', 8_000_000],
        ['cat_freelance', 150_000],
      ]);
    });

    it('lists the largest expenses of the period', async () => {
      const report = await load();
      expect(report.largest.map((item) => item.amountMinor)).toEqual([250_050, 70_000, 30_000]);
    });

    it('shows the trend of the last six months, the selected one last', async () => {
      const report = await load();
      expect(report.trend).toHaveLength(6);
      expect(report.trend[0]?.range).toEqual({ from: '2026-07-01', to: '2026-07-31' });
      expect(report.trend[4]).toEqual({ range: { from: '2026-11-01', to: '2026-11-30' }, incomeMinor: 6_000_000, expenseMinor: 1_099_999 });
      expect(report.trend[5]).toMatchObject({ incomeMinor: 8_150_000, expenseMinor: 370_050 });
    });

    it('reports a year month by month', async () => {
      const report = await load({ period: 'year' });
      expect(report.unit).toBe('month');
      expect(report.buckets).toHaveLength(12);
      expect(report.buckets[10]).toMatchObject({ incomeMinor: 6_000_000, expenseMinor: 1_099_999 });
      expect(report.buckets[11]).toMatchObject({ incomeMinor: 8_150_000, expenseMinor: 370_050 });
      expect(report.trend.map((bucket) => bucket.range.from)).toEqual(['2023-01-01', '2024-01-01', '2025-01-01', '2026-01-01']);
      expect(report.trend[2]).toMatchObject({ incomeMinor: 0, expenseMinor: 40_000 });
    });

    it('uses the chosen week start', async () => {
      const report = await load({ period: 'week', weekStart: 6 });
      expect(report.range).toEqual({ from: '2026-12-05', to: '2026-12-11' });
      expect(report.totals).toEqual({ count: 2, incomeMinor: 0, expenseMinor: 50_000 });
      expect(report.buckets).toHaveLength(7);
      expect(report.trend).toHaveLength(8);
    });

    it('refuses an anchor that is not a calendar date', async () => {
      await expect(load({ anchor: '2026-02-30' })).rejects.toThrow(RangeError);
    });

    describe('a custom range', () => {
      const custom = (from: string, to: string) => createReportService(db.executor, clock).load({ period: 'custom', range: { from, to }, weekStart: 0 });

      it('adds only the days picked, both ends included', async () => {
        const report = await custom('2026-11-20', '2026-12-02');
        expect(report.range).toEqual({ from: '2026-11-20', to: '2026-12-02' });
        expect(report.totals).toEqual({ count: 4, incomeMinor: 14_000_000, expenseMinor: 1_250_049 });
        expect(report.unit).toBe('day');
        expect(report.buckets).toHaveLength(13);
        expect(report.trend).toEqual([]);
        // 7 to 19 November: nothing was recorded.
        expect(report.comparison.previous).toEqual({ from: '2026-11-07', to: '2026-11-19' });
        expect(report.comparison.previousTotals.count).toBe(0);
      });

      it('gives month bars that add up to the total when the range starts mid-month', async () => {
        const report = await custom('2026-11-10', '2026-12-31');
        expect(report.unit).toBe('month');
        expect(report.buckets.map((bucket) => bucket.range)).toEqual([
          { from: '2026-11-10', to: '2026-11-30' },
          { from: '2026-12-01', to: '2026-12-31' },
        ]);
        // The 3 November expense is before the range.
        expect(report.buckets[0]?.expenseMinor).toBe(999_999);
        expect(report.buckets.reduce((sum, bucket) => sum + bucket.expenseMinor, 0)).toBe(report.totals.expenseMinor);
      });

      it('keeps two ranges with the same first day apart in the cache', async () => {
        const short = await custom('2026-11-01', '2026-11-05');
        const long = await custom('2026-11-01', '2026-11-30');
        expect(short.totals.expenseMinor).toBe(100_000);
        expect(long.totals.expenseMinor).toBe(1_099_999);
      });

      it('refuses a reversed range and a date that does not exist', async () => {
        await expect(custom('2026-12-02', '2026-12-01')).rejects.toThrow(RangeError);
        await expect(custom('2026-02-30', '2026-12-01')).rejects.toThrow(RangeError);
      });
    });

    it('shows a new entry at once although the report is cached', async () => {
      const before = await load();
      await add('expense', 5_000, '2026-12-09');
      const after = await load();
      expect(after.totals.expenseMinor).toBe(before.totals.expenseMinor + 5_000);
    });
  });
});
