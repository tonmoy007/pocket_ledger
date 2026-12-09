import { configureConnection, initializeSchema } from '@/db/bootstrap';
import type { ManualEntryInput } from '@/domain/transaction/manual-entry';
import { createDashboardService, RECENT_LIMIT } from '@/services/dashboard-service';
import { createTransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

// Wednesday 9 December 2026.
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const clock = () => NOW;

describe('dashboard service', () => {
  let db: TestDatabase;
  let ids: number;

  async function add(type: 'income' | 'expense', amountMinor: number, transactionDate: string, categoryId?: string) {
    const entry: ManualEntryInput = {
      id: `id-${String(++ids).padStart(3, '0')}`,
      type,
      amountMinor,
      categoryId: categoryId ?? (type === 'income' ? 'cat_salary' : 'cat_food'),
      transactionDate,
      merchant: null,
      description: null,
      notes: null,
    };
    await createTransactionService({ db: db.executor, newId: () => `log-${String(++ids)}`, clock }).addManual(entry);
    return entry.id;
  }

  const load = (overrides: Partial<Parameters<ReturnType<typeof createDashboardService>['load']>[0]> = {}) =>
    createDashboardService(db.executor, clock).load({ period: 'month', openingBalance: null, weekStart: 0, ...overrides });

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    ids = 0;
  });

  afterEach(() => db.close());

  it('shows an empty ledger as Net zero', async () => {
    const snapshot = await load();
    expect(snapshot.hasTransactions).toBe(false);
    expect(snapshot.balance).toEqual({ kind: 'net', amountMinor: 0 });
    expect(snapshot.recent).toEqual([]);
    expect(snapshot.categories).toEqual({ top: [], otherMinor: 0, totalMinor: 0 });
  });

  describe('with entries', () => {
    beforeEach(async () => {
      await add('income', 5_000_000, '2026-10-31'); // before the opening date
      await add('expense', 100_000, '2026-11-03', 'cat_transportation'); // last month, same days
      await add('expense', 999_999, '2026-11-20'); // last month, later days
      await add('income', 8_000_000, '2026-12-01');
      await add('expense', 250_050, '2026-12-02', 'cat_food');
      await add('expense', 30_000, '2026-12-08', 'cat_transportation');
      await add('expense', 70_000, '2026-12-15', 'cat_utilities'); // future-dated, this month
      // Deleted entries never count.
      const deleted = await add('expense', 123_456_789, '2026-12-09');
      await db.executor.run('UPDATE transactions SET deleted_at = ? WHERE id = ?', [NOW.toISOString(), deleted]);
    });

    it('labels the figure Net until an opening balance is set, counting every date up to today', async () => {
      const snapshot = await load();
      expect(snapshot.balance).toEqual({
        kind: 'net',
        amountMinor: 5_000_000 + 8_000_000 - 100_000 - 999_999 - 250_050 - 30_000,
      });
    });

    it('computes Balance from the opening date only and leaves future entries out', async () => {
      const snapshot = await load({ openingBalance: { amountMinor: 200_000, date: '2026-11-01' } });
      expect(snapshot.balance).toEqual({
        kind: 'balance',
        amountMinor: 200_000 + 8_000_000 - 100_000 - 999_999 - 250_050 - 30_000,
        since: '2026-11-01',
      });
      const today = await load({ openingBalance: { amountMinor: -50_000, date: '2026-12-09' } });
      expect(today.balance).toEqual({ kind: 'balance', amountMinor: -50_000, since: '2026-12-09' });
    });

    it('totals the whole month, future-dated entries included', async () => {
      const snapshot = await load();
      expect(snapshot.period.range).toEqual({ from: '2026-12-01', to: '2026-12-31' });
      expect(snapshot.period.totals).toEqual({ count: 4, incomeMinor: 8_000_000, expenseMinor: 350_050 });
      expect(snapshot.categories.top.map((item) => [item.categoryId, item.totalMinor])).toEqual([
        ['cat_food', 250_050],
        ['cat_utilities', 70_000],
        ['cat_transportation', 30_000],
      ]);
      expect(snapshot.categories.totalMinor).toBe(350_050);
    });

    it('compares spending so far with the same days of last month', async () => {
      const { comparison } = await load();
      expect(comparison.ranges.previous).toEqual({ from: '2026-11-01', to: '2026-11-09' });
      expect(comparison.current.expenseMinor).toBe(280_050);
      expect(comparison.previous.expenseMinor).toBe(100_000);
    });

    it('uses the chosen week start for the week', async () => {
      const saturday = await load({ period: 'week', weekStart: 6 });
      expect(saturday.period.range).toEqual({ from: '2026-12-05', to: '2026-12-11' });
      expect(saturday.period.totals).toEqual({ count: 1, incomeMinor: 0, expenseMinor: 30_000 });
      const monday = await load({ period: 'week', weekStart: 1 });
      expect(monday.period.range).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    });

    it("totals today's live entries", async () => {
      await add('expense', 4_500, '2026-12-09');
      await add('income', 1_000, '2026-12-09');
      expect((await load()).todayTotals).toEqual({ count: 2, incomeMinor: 1_000, expenseMinor: 4_500 });
    });

    it('lists the latest live entries', async () => {
      const snapshot = await load();
      expect(snapshot.hasTransactions).toBe(true);
      expect(snapshot.recent).toHaveLength(RECENT_LIMIT);
      expect(snapshot.recent[0]?.transactionDate).toBe('2026-12-15');
      expect(snapshot.recent.some((item) => item.amountMinor === 123_456_789)).toBe(false);
    });
  });
});
