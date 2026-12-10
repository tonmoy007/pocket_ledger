import { configureConnection, initializeSchema } from '@/db/bootstrap';
import type { SqlExecutor } from '@/db/sql-executor';
import { createDashboardService, dashboardCacheKey } from '@/services/dashboard-service';
import { createDerivedCache, DERIVED_CACHE_FORMAT } from '@/services/derived-cache';
import { createSettingsService } from '@/services/settings-service';
import { createSettingsRepository } from '@/db/repositories/settings-repository';
import { createTransactionService } from '@/services/transaction-service';
import { useSettingsStore } from '@/stores/settings-store';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

describe('derived_cache (D-53)', () => {
  let db: TestDatabase;
  let now: Date;
  const clock = () => now;

  beforeEach(async () => {
    db = createTestDatabase();
    now = new Date(2026, 11, 9, 12, 0, 0);
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
  });

  afterEach(() => db.close());

  const rows = () => db.executor.getAll<{ key: string; day: string; ledger_version: number }>('SELECT key, day, ledger_version FROM derived_cache ORDER BY key');

  it('computes once and serves the stored figure until something changes', async () => {
    const cache = createDerivedCache(db.executor, clock);
    const compute = jest.fn(async () => ({ total: 42 }));
    expect(await cache.get('k', compute)).toEqual({ total: 42 });
    expect(await cache.get('k', compute)).toEqual({ total: 42 });
    expect(compute).toHaveBeenCalledTimes(1);
    expect(await rows()).toEqual([expect.objectContaining({ key: `k#${DERIVED_CACHE_FORMAT}`, day: '2026-12-09' })]);
  });

  it('computes again after any ledger write, and deletes the stale rows', async () => {
    const cache = createDerivedCache(db.executor, clock);
    const compute = jest.fn(async () => 1);
    await cache.get('a', compute);
    await cache.get('b', compute);
    await db.executor.run("UPDATE settings SET value = value WHERE key = (SELECT key FROM settings LIMIT 1)");
    await db.executor.run("UPDATE categories SET name = name WHERE id = 'cat_food'");
    await cache.get('a', compute);
    expect(compute).toHaveBeenCalledTimes(3);
    expect((await rows()).map((row) => row.key)).toEqual([`a#${DERIVED_CACHE_FORMAT}`]);
  });

  it('computes again on a new day', async () => {
    const cache = createDerivedCache(db.executor, clock);
    const compute = jest.fn(async () => 1);
    await cache.get('a', compute);
    now = new Date(2026, 11, 10, 0, 1, 0);
    await cache.get('a', compute);
    expect(compute).toHaveBeenCalledTimes(2);
    expect((await rows()).map((row) => row.day)).toEqual(['2026-12-10']);
  });

  it('does not store a figure when the ledger changed while it was computed', async () => {
    const cache = createDerivedCache(db.executor, clock);
    let calls = 0;
    const compute = async () => {
      calls++;
      await db.executor.run("UPDATE categories SET name = name WHERE id = 'cat_food'");
      return calls;
    };
    expect(await cache.get('a', compute)).toBe(1);
    expect(await rows()).toEqual([]);
    expect(await cache.get('a', compute)).toBe(2);
  });

  it('ignores a stored value it cannot read and still answers', async () => {
    const cache = createDerivedCache(db.executor, clock);
    await cache.get('a', async () => 1);
    await db.executor.run("UPDATE derived_cache SET value = 'not json'");
    await expect(cache.get('a', async () => 2)).resolves.toBe(2);
    await db.executor.run("UPDATE derived_cache SET value = '{\"format\":0,\"data\":7}'");
    await expect(cache.get('a', async () => 3)).resolves.toBe(3);
  });

  it('computes without the cache when the cache table is unusable', async () => {
    await db.executor.exec('DROP TABLE derived_cache');
    const cache = createDerivedCache(db.executor, clock);
    await expect(cache.get('a', async () => 5)).resolves.toBe(5);
    await expect(cache.get('a', async () => 6)).resolves.toBe(6);
  });

  it('never bumps ledger_version itself', async () => {
    const version = async (executor: SqlExecutor) =>
      (await executor.getFirst<{ v: number }>('SELECT ledger_version AS v FROM ledger_state'))?.v;
    const before = await version(db.executor);
    await createDerivedCache(db.executor, clock).get('a', async () => 1);
    expect(await version(db.executor)).toBe(before);
  });

  describe('Home', () => {
    const request = { period: 'month' as const, openingBalance: null, weekStart: 0 as const };

    it('caches per input: period, week start and opening balance are in the key', () => {
      expect(dashboardCacheKey(request)).not.toBe(dashboardCacheKey({ ...request, period: 'week' }));
      expect(dashboardCacheKey(request)).not.toBe(dashboardCacheKey({ ...request, weekStart: 6 }));
      expect(dashboardCacheKey({ ...request, openingBalance: { amountMinor: 1, date: '2026-12-01' } })).not.toBe(
        dashboardCacheKey({ ...request, openingBalance: { amountMinor: 2, date: '2026-12-01' } }),
      );
    });

    it('shows a new entry and a new opening balance at once', async () => {
      const dashboard = createDashboardService(db.executor, clock);
      expect((await dashboard.load(request)).todayTotals.expenseMinor).toBe(0);
      await createTransactionService({ db: db.executor, newId: () => `id-${Math.random()}`, clock }).addManual({
        id: 'tx-1',
        type: 'expense',
        amountMinor: 12_345,
        categoryId: 'cat_food',
        transactionDate: '2026-12-09',
        merchant: null,
        description: null,
        notes: null,
      });
      expect((await dashboard.load(request)).todayTotals.expenseMinor).toBe(12_345);
      await createSettingsService(createSettingsRepository(db.executor), useSettingsStore, clock).setOpeningBalance({ amountMinor: 100_000, date: '2026-12-01' });
      const withOpening = await dashboard.load({ ...request, openingBalance: { amountMinor: 100_000, date: '2026-12-01' } });
      expect(withOpening.balance).toEqual({ kind: 'balance', amountMinor: 100_000 - 12_345, since: '2026-12-01' });
    });
  });
});
