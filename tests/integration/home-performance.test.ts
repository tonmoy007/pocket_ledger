import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { insertBulkTransactions } from '@/db/dev-bulk-insert';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor, SqlParams } from '@/db/sql-executor';
import { summarizeTimings, timeHomeAndReports } from '@/dev/home-timing';
import { makeSampleTransactions } from '@/dev/sample-entries';
import { NO_FILTER, toQuery } from '@/domain/transaction/transaction-query';
import type { DerivedCache } from '@/services/derived-cache';
import { createItemTrendService } from '@/services/item-trend-service';
import { createDashboardService } from '@/services/dashboard-service';
import { createRecurringService } from '@/services/recurring-service';
import { createReportService } from '@/services/report-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

/**
 * SRS §3: Home with 20,000 transactions, each Home query 50 ms or less at the 95th percentile.
 * Measured here on Node's SQLite on the CI machine, which is faster than the 4 GB reference phone:
 * the phone is measured on the phone day (Settings → Developer tools → Time Home and Reports). What
 * this test guarantees on every change is the query plans (D-61): no query of Home, the reports or
 * the list reads the whole `transactions` table row by row.
 */
const COUNT = 20_000;
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const clock = () => NOW;
const NO_CACHE: DerivedCache = { get: (_key, compute) => compute() };
const report = process.env.PERF_REPORT === '1';

interface Recorded {
  readonly sql: string;
  readonly params: SqlParams;
}

/** Passes every call through and remembers the reads, so their plans and times can be checked. */
function recording(inner: SqlExecutor, log: Recorded[]): SqlExecutor {
  const wrap = (executor: SqlExecutor): SqlExecutor => ({
    exec: (sql) => executor.exec(sql),
    run: (sql, params) => executor.run(sql, params),
    getFirst: (sql, params = []) => {
      log.push({ sql, params });
      return executor.getFirst(sql, params);
    },
    getAll: (sql, params = []) => {
      log.push({ sql, params });
      return executor.getAll(sql, params);
    },
    transaction: (task) => executor.transaction((tx) => task(wrap(tx))),
  });
  return wrap(inner);
}

describe(`Home and reports with ${COUNT.toLocaleString('en')} transactions`, () => {
  let db: TestDatabase;
  const queries: Recorded[] = [];

  beforeAll(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    let next = 0;
    const rows = makeSampleTransactions(COUNT, '2026-12-09', () => `bulk-${String(++next).padStart(6, '0')}`);
    await insertBulkTransactions(db.executor, rows, NOW.toISOString());
    // About one in fifty deleted, as undo leaves them.
    await db.executor.run("UPDATE transactions SET deleted_at = ? WHERE substr(id, -2) = '00'", [NOW.toISOString()]);
    // No ANALYZE: phones never run it, so the planner must pick good indexes without statistics.

    const recorder = recording(db.executor, queries);
    await createDashboardService(recorder, clock, NO_CACHE).load({ period: 'month', openingBalance: null, weekStart: 6 });
    await createDashboardService(recorder, clock, NO_CACHE).load({
      period: 'week',
      openingBalance: { amountMinor: 1_000_000, date: '2026-01-01' },
      weekStart: 6,
    });
    for (const period of ['week', 'month', 'year'] as const) {
      await createReportService(recorder, clock, NO_CACHE).load({ period, anchor: null, weekStart: 6 });
    }
    await createItemTrendService(recorder, clock, NO_CACHE).load({ period: 'month', range: { from: '2026-12-01', to: '2026-12-31' }, weekStart: 6 });
    // Home's bill section: one tracked bill with a due date, the suggestions and the income cycle.
    const bills = createRecurringService({ db: db.executor, newId: () => `bill-${++next}`, clock, cache: NO_CACHE });
    await bills.addBill({
      id: 'bill-1',
      origin: 'manual',
      name: 'Internet',
      amountMinor: 120_000,
      categoryId: 'cat_utilities',
      merchant: 'Link3',
      frequency: 'monthly',
      intervalDays: null,
      nextDueDate: '2026-12-10',
      isVariable: false,
      remindDaysBefore: 3,
    });
    await createRecurringService({ db: recorder, newId: () => `bill-${++next}`, clock, cache: NO_CACHE }).overview(null);
    const transactions = createTransactionRepository(recorder);
    const filtered = toQuery({ ...NO_FILTER, period: 'this_month', type: 'expense', categoryId: 'cat_food', source: 'manual' }, '2026-12-09');
    await transactions.listPage(toQuery(NO_FILTER, '2026-12-09'), null, 30);
    await transactions.listPage(filtered, null, 30);
    await transactions.summarize(filtered);
  }, 60_000);

  afterAll(() => db.close());

  it('holds the generated ledger', async () => {
    const row = await db.executor.getFirst<{ n: number }>('SELECT count(*) AS n FROM transactions');
    expect(row?.n).toBe(COUNT);
  });

  it('never scans the whole transactions table', async () => {
    const reads = queries.filter((query) => /\btransactions\b/.test(query.sql));
    expect(reads.length).toBeGreaterThan(20);
    const scans: string[] = [];
    const lines: string[] = [];
    for (const query of reads) {
      const plan = await db.executor.getAll<{ detail: string }>(`EXPLAIN QUERY PLAN ${query.sql}`, query.params);
      const name = query.sql.replace(/\s+/g, ' ').slice(0, 70);
      for (const step of plan) {
        lines.push(`${step.detail.padEnd(90)} ${name}`);
        // Allowed: a search, a scan of a covering index (it reads the small index, not the table), and
        // a scan in list order that stops at its LIMIT. Not allowed: reading every row of the table.
        const fullScan = /^SCAN (t|transactions)\b/.test(step.detail) && !/USING COVERING INDEX/.test(step.detail);
        const pagedInOrder = /USING INDEX idx_transactions_live_order/.test(step.detail) && /\bLIMIT\b/.test(query.sql);
        if (fullScan && !pagedInOrder) scans.push(`${step.detail} :: ${name}`);
      }
    }
    if (report) process.stdout.write(`\nQuery plans:\n${lines.join('\n')}\n`);
    expect(scans).toEqual([]);
  });

  it('answers each query within the SRS §3 budget of 50 ms at the 95th percentile', async () => {
    const slow: string[] = [];
    const lines: string[] = [];
    const unique = [...new Map(queries.map((query) => [`${query.sql}|${JSON.stringify(query.params)}`, query])).values()];
    for (const query of unique) {
      const samples: number[] = [];
      for (let run = 0; run < 20; run++) {
        const start = performance.now();
        await db.executor.getAll(query.sql, query.params);
        samples.push(performance.now() - start);
      }
      const timing = summarizeTimings(samples);
      const name = query.sql.replace(/\s+/g, ' ').slice(0, 90);
      lines.push(`${timing.p95Ms.toFixed(2).padStart(8)} ms p95  ${name}`);
      if (timing.p95Ms > 50) slow.push(`${timing.p95Ms.toFixed(1)} ms: ${name}`);
    }
    if (report) process.stdout.write(`\nPer-query p95 (Node SQLite, ${COUNT} rows):\n${lines.join('\n')}\n`);
    expect(slow).toEqual([]);
  });

  it('computes all of Home and the month report quickly enough to stay inside the 1.5 s balance budget', async () => {
    const result = await timeHomeAndReports(db.executor, 6, 10, clock);
    if (report) {
      process.stdout.write(
        `\nWhole screens, cache bypassed: Home median ${result.home.medianMs.toFixed(1)} ms, p95 ${result.home.p95Ms.toFixed(1)} ms; ` +
          `month report median ${result.report.medianMs.toFixed(1)} ms, p95 ${result.report.p95Ms.toFixed(1)} ms\n`,
      );
    }
    // Generous bound for slow CI machines; the phone is measured separately.
    expect(result.home.p95Ms).toBeLessThan(500);
    expect(result.report.p95Ms).toBeLessThan(1000);
  });

  it('serves a repeated Home load from derived_cache', async () => {
    const dashboard = createDashboardService(db.executor, clock);
    const request = { period: 'month' as const, openingBalance: null, weekStart: 6 as const };
    const first = await dashboard.load(request);
    const start = performance.now();
    const second = await dashboard.load(request);
    const cachedMs = performance.now() - start;
    expect(second).toEqual(first);
    if (report) process.stdout.write(`\nHome from derived_cache: ${cachedMs.toFixed(2)} ms\n`);
    expect(cachedMs).toBeLessThan(50);
  });
});

describe('summarizeTimings', () => {
  it('reads the median, 95th percentile and maximum', () => {
    const samples = Array.from({ length: 20 }, (_, index) => index + 1);
    expect(summarizeTimings(samples)).toEqual({ medianMs: 10, p95Ms: 19, maxMs: 20 });
    expect(summarizeTimings([])).toEqual({ medianMs: 0, p95Ms: 0, maxMs: 0 });
  });
});
