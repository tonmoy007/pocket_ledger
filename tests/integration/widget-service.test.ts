import { configureConnection, initializeSchema } from '@/db/bootstrap';
import type { TransactionType } from '@/domain/transaction/transaction';
import { createDashboardService } from '@/services/dashboard-service';
import { createTransactionService } from '@/services/transaction-service';
import { computeWidgetSnapshot, createWidgetService, type WidgetSettings } from '@/services/widget-service';
import type { WidgetSnapshot } from '@/services/widget-snapshot';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

// Tuesday 29 December 2026: the seven prepared days cross into January.
const clock = () => new Date(2026, 11, 29, 12, 0, 0);
const SETTINGS: WidgetSettings = {
  language: 'en',
  currency: { code: 'BDT', symbol: '৳' },
  widgetAmounts: true,
  quickAddItems: [
    { id: 'q1', name: 'Rickshaw', type: 'expense', categoryId: 'cat_transportation', defaultAmountMinor: 6_000, description: null, notes: null },
    { id: 'q2', name: 'Gone', type: 'expense', categoryId: 'cat_missing', defaultAmountMinor: 6_000, description: null, notes: null },
  ],
};

describe('widget service', () => {
  let db: TestDatabase;
  let ids: number;
  let stored: string | null;
  let writes: number;
  let settings: WidgetSettings;
  const bridge = {
    setSnapshot: async (json: string) => {
      stored = json;
      writes += 1;
    },
    clear: async () => {
      stored = null;
    },
  };

  const transactions = () => createTransactionService({ db: db.executor, newId: () => `log-${++ids}`, clock });
  async function add(type: TransactionType, amountMinor: number, transactionDate: string) {
    const id = `id-${++ids}`;
    await transactions().addManual({ id, type, amountMinor, categoryId: type === 'income' ? 'cat_salary' : 'cat_food', transactionDate, merchant: null, description: null, notes: null });
    return id;
  }
  const parsed = () => JSON.parse(stored ?? 'null') as WidgetSnapshot;
  const service = () => createWidgetService({ db: db.executor, bridge, settings: () => settings, clock });

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    ids = 0;
    stored = null;
    writes = 0;
    settings = SETTINGS;
    await add('income', 1_000_000, '2026-12-01');
    await add('expense', 750_000, '2026-12-10');
    await add('expense', 50_000, '2026-12-29');
    await add('expense', 20_000, '2026-12-31'); // already dated ahead
  });

  afterEach(() => db.close());

  it('prepares seven days, counts entries dated ahead and starts the new month fresh', async () => {
    const { days } = await computeWidgetSnapshot(db.executor, SETTINGS, clock);
    expect(days.map((day) => day.date)).toEqual(['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04']);
    expect(days.map((day) => day.amount)).toEqual(['৳500', '৳0', '৳200', '৳0', '৳0', '৳0', '৳0']);
    expect(days[0]).toMatchObject({ line: 'This month ৳8,200', fill: 82, tone: 'warning' });
    expect(days[3]).toMatchObject({ line: 'This month ৳0', fill: 0, tone: 'empty' });
  });

  it('matches Home after adding and deleting', async () => {
    const id = await add('expense', 120_000, '2026-12-29');
    const home = await createDashboardService(db.executor, clock).load({ period: 'month', openingBalance: null, weekStart: 0 });
    expect(home.todayTotals.expenseMinor).toBe(170_000);
    expect((await computeWidgetSnapshot(db.executor, SETTINGS, clock)).days[0]).toMatchObject({ amount: '৳1,700', line: 'This month ৳9,400', tone: 'danger' });
    const row = await db.executor.getFirst<{ updated_at: string }>('SELECT updated_at FROM transactions WHERE id = ?', [id]);
    await transactions().delete(id, row?.updated_at ?? '');
    expect((await computeWidgetSnapshot(db.executor, SETTINGS, clock)).days[0]).toMatchObject({ amount: '৳500', tone: 'warning' });
  });

  it('leaves out a saved item whose category is gone', async () => {
    expect((await computeWidgetSnapshot(db.executor, SETTINGS, clock)).items).toEqual([{ id: 'q1', name: 'Rickshaw', icon: 'bus', type: 'expense' }]);
  });

  it('writes only when the text changed', async () => {
    const widgets = service();
    await widgets.refresh();
    await widgets.refresh();
    expect(writes).toBe(1);
    await add('expense', 100, '2026-12-29');
    await widgets.refresh();
    expect(writes).toBe(2);
  });

  it('replaces the stored amounts when they are turned off, whatever was still running', async () => {
    const widgets = service();
    const first = widgets.refresh();
    settings = { ...SETTINGS, widgetAmounts: false };
    await Promise.all([first, widgets.refresh()]);
    expect(parsed().hidden).toBe(true);
    expect(stored).not.toMatch(/৳[0-9]/);
  });

  it('deletes the stored text when it cannot be worked out or stored, and recovers', async () => {
    const widgets = service();
    await widgets.refresh();
    const good = bridge.setSnapshot;
    bridge.setSnapshot = async () => {
      throw new Error('no key');
    };
    await add('expense', 100, '2026-12-29');
    await expect(widgets.refresh()).resolves.toBeUndefined();
    expect(stored).toBeNull();
    bridge.setSnapshot = good;
    await widgets.refresh();
    expect(parsed().days[0]?.amount).toBe('৳501');
  });
});
