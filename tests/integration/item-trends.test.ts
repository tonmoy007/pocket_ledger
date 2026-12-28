import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { createDashboardService } from '@/services/dashboard-service';
import { createItemTrendService } from '@/services/item-trend-service';
import { createReceiptMatchService } from '@/services/receipt-match-service';
import { createReceiptService } from '@/services/receipt-service';
import { createReportService } from '@/services/report-service';
import { createTransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';
import { splitReceiptEntry } from '../helpers/split-receipt';

const NOW = new Date(2026, 11, 9, 12, 0, 0);
const clock = () => NOW;
const DECEMBER = { from: '2026-12-01', to: '2026-12-31' };

describe('trends of categories and items (D-290, D-291)', () => {
  let db: TestDatabase;
  let ids: number;
  const newId = () => `id-${String(++ids).padStart(4, '0')}`;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    ids = 0;
  });
  afterEach(() => db.close());

  const spend = (amountMinor: number, transactionDate: string, categoryId: string) =>
    createTransactionService({ db: db.executor, newId, clock }).addManual({ id: newId(), type: 'expense', amountMinor, categoryId, transactionDate, merchant: null, description: null, notes: null });

  async function scan(id: string, date: string, lines: readonly (readonly [string, number])[], discountMinor: number | null = null) {
    await createReceiptService({
      db: db.executor, newId, clock, keepImages: () => false,
      imageStore: { persist: async () => [], remove: async () => undefined, discard: async () => undefined },
    }).save({
      receiptId: id, transactionId: `${id}-t`, merchant: 'Test Shop', receiptDate: date, categoryId: 'cat_groceries',
      items: lines.map(([name, totalMinor], index) => ({ id: `${id}-${index}`, name, quantity: 1, unitPriceMinor: null, totalMinor })),
      subtotalMinor: null, taxMinor: null, discountMinor, roundingMinor: null,
      totalMinor: lines.reduce((sum, line) => sum + line[1], 0) - (discountMinor ?? 0),
      ocrStatus: 'completed', rawOcrText: null, images: [],
    });
    await createReceiptMatchService({ db: db.executor, newId, clock }).matchSure(id);
  }

  const report = () => createReportService(db.executor, clock).load({ period: 'month', anchor: null, weekStart: 0 });
  const items = (period: 'month' | 'custom' = 'month') => createItemTrendService(db.executor, clock).load({ period, range: DECEMBER, weekStart: 0 });

  it('category bars add up to the totals of each period, on Home as in Reports', async () => {
    await spend(10_000, '2026-10-03', 'cat_food');
    await spend(8_000, '2026-11-02', 'cat_food');
    await spend(7_000, '2026-11-25', 'cat_transportation');
    await scan('r1', '2026-12-02', [['Potato', 5_000], ['Paracetamol tablet', 2_000]]);
    await spend(9_000, '2026-12-08', 'cat_food');
    await spend(4_000, '2026-12-20', 'cat_food'); // dated later this month

    const { spendTrends, trend, comparison, categories } = await report();
    const all = Object.values(spendTrends?.expense ?? {});
    expect(trend.map((_, index) => all.reduce((sum, row) => sum + (row.bars[index] ?? 0), 0))).toEqual(trend.map((bucket) => bucket.expenseMinor));
    expect(all.reduce((sum, row) => sum + row.currentMinor, 0)).toBe(comparison.currentTotals.expenseMinor);
    expect(all.reduce((sum, row) => sum + row.beforeMinor, 0)).toBe(comparison.previousTotals.expenseMinor);
    for (const row of categories.expense.top) expect(spendTrends?.expense[row.categoryId ?? 'none']?.bars.at(-1)).toBe(row.totalMinor);
    expect(spendTrends?.expense.cat_food).toEqual({ currentMinor: 9_000, beforeMinor: 8_000, bars: [0, 0, 0, 10_000, 8_000, 13_000] });
    const groups = Object.values(spendTrends?.groups ?? {});
    expect(groups.reduce((sum, row) => sum + row.beforeMinor, 0)).toBe(comparison.previousTotals.expenseMinor);

    const home = await createDashboardService(db.executor, clock).load({ period: 'month', openingBalance: null, weekStart: 0 });
    expect(home.trends?.expense).toEqual(spendTrends?.expense);
  });

  it('shows matched items and unmatched names, and how much of the spending they cover', async () => {
    await scan('r0', '2026-11-04', [['Potato', 4_000]]);
    await scan('r1', '2026-12-02', [['Potato', 5_000], ['QZX THING', 3_000]], 1_000);
    await spend(13_000, '2026-12-03', 'cat_housing');

    const value = await items();
    expect(value.rows).toMatchObject([
      { kind: 'item', item: { builtinKey: 'potato' }, totalMinor: 5_000, times: 1, sums: { currentMinor: 5_000, beforeMinor: 4_000 } },
      { kind: 'printed', printed: 'QZX THING', receiptId: 'r1', totalMinor: 3_000 },
    ]);
    // 80 of lines, 10 off: 70 was paid.
    expect(value).toMatchObject({ coveredMinor: 7_000, spentMinor: 20_000, hasPast: true });
    expect((await items('custom')).rows[0]?.sums).toBeNull();
  });

  it('leaves out deleted entries, and counts a receipt shared by two entries once', async () => {
    await scan('r1', '2026-12-02', [['Potato', 5_000]]);
    await scan('r2', '2026-12-03', [['Potato', 9_000]]);
    await db.executor.run("UPDATE transactions SET deleted_at = ? WHERE id = 'r2-t'", [NOW.toISOString()]);
    await splitReceiptEntry(db.executor, 'r1-t', 'r1', [
      { id: 'r1-t', categoryId: 'cat_groceries', amountMinor: 3_000 },
      { id: 'r1-b', categoryId: 'cat_household', amountMinor: 2_000 },
    ]);
    const value = await items();
    expect(value.rows.map((row) => row.totalMinor)).toEqual([5_000]);
    expect(value).toMatchObject({ coveredMinor: 5_000, spentMinor: 5_000 });
  });

  it('follows the date of the entry, and a new answer about a name', async () => {
    await scan('r1', '2026-12-02', [['QZX THING', 3_000]]);
    await db.executor.run("UPDATE transactions SET transaction_date = '2026-11-15' WHERE id = 'r1-t'");
    expect((await items()).rows).toEqual([]);
    await db.executor.run("UPDATE transactions SET transaction_date = '2026-12-04' WHERE id = 'r1-t'");
    const [row] = (await items()).rows;
    expect(row?.kind).toBe('printed');
    const match = createReceiptMatchService({ db: db.executor, newId, clock });
    const [group] = (await match.view('r1')).groups;
    await match.confirm({ receiptId: 'r1', answers: [{ key: group?.key ?? '', choice: { kind: 'leave' } }] });
    expect((await items()).rows.map((entry) => entry.kind)).toEqual(['other']);
  });
});
