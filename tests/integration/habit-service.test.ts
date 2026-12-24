import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { createHabitService, HabitError, type HabitService } from '@/services/habit-service';
import { createRecurringService, type RecurringService } from '@/services/recurring-service';
import { createTransactionService, type TransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

/** SRS §17 M5 acceptance, on real SQL. */
describe('habit service (H1, SRS §23)', () => {
  let db: TestDatabase;
  let now: Date;
  let ids: number;
  let habit: HabitService;
  let transactions: TransactionService;
  let bills: RecurringService;

  const clock = () => now;
  const newId = () => `id-${++ids}`;
  const at = (date: string, time = '12:00:00') => {
    now = new Date(`${date}T${time}`);
  };
  const count = async (sql: string, params: (string | number | null)[] = []) =>
    (await db.executor.getFirst<{ n: number }>(sql, params))?.n ?? -1;
  const noContext = { handSetIncomeDate: null, openingBalance: null } as const;

  let entries = 0;
  async function add(type: 'income' | 'expense', amountMinor: number, date: string, categoryId = type === 'income' ? 'cat_salary' : 'cat_food') {
    const id = `tx-${++entries}`;
    await transactions.addManual({ id, type, amountMinor, categoryId, transactionDate: date, merchant: null, description: null, notes: null });
    return id;
  }

  async function places() {
    await habit.addPlace({ id: 'cash', name: 'Cash', kind: 'cash' });
    await habit.addPlace({ id: 'bkash', name: 'bKash', kind: 'bkash' });
  }

  async function check(cash: number, bkash: number, extra: Partial<Record<string, unknown>> = {}) {
    const start = await habit.pocketCheckStart(noContext);
    return habit.savePocketCheck({
      checkId: start.checkId,
      counts: [
        { placeId: 'cash', amountMinor: cash },
        { placeId: 'bkash', amountMinor: bkash },
      ],
      expectedMinor: start.expectedMinor,
      parts: [],
      extra: null,
      confirmedRecheck: false,
      ...extra,
    });
  }

  async function onHand() {
    const start = await habit.pocketCheckStart(noContext);
    return start.onHand;
  }

  beforeEach(async () => {
    db = createTestDatabase();
    ids = 0;
    entries = 0;
    at('2026-12-01');
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    habit = createHabitService({ db: db.executor, newId, clock });
    transactions = createTransactionService({ db: db.executor, newId, clock });
    bills = createRecurringService({ db: db.executor, newId, clock });
  });

  afterEach(() => db.close());

  describe('Pocket Check', () => {
    it('the first count only sets the baseline; the next one finds the untracked money', async () => {
      await places();
      const first = await check(100_000, 200_000);
      expect(first.result).toEqual({ kind: 'baseline', countedMinor: 300_000 });
      expect(await count("SELECT count(*) AS n FROM transactions WHERE source = 'reconcile'")).toBe(0);

      at('2026-12-03');
      await add('expense', 20_000, '2026-12-02');
      at('2026-12-05', '18:00:00');
      const start = await habit.pocketCheckStart(noContext);
      expect(start.expectedMinor).toBe(280_000);
      // ৳640 went untracked: ৳2,160 counted where ৳2,800 was expected.
      const saved = await habit.savePocketCheck({
        checkId: start.checkId,
        counts: [
          { placeId: 'cash', amountMinor: 16_000 },
          { placeId: 'bkash', amountMinor: 200_000 },
        ],
        expectedMinor: 280_000,
        parts: [{ kind: 'category', categoryId: 'cat_transportation', amountMinor: 4_000 }],
        extra: null,
        confirmedRecheck: true,
      });
      expect(saved.result).toEqual({ kind: 'untracked', countedMinor: 216_000, expectedMinor: 280_000, gapMinor: 64_000 });
      const rows = await db.executor.getAll('SELECT category_id, amount_minor, source, transaction_date FROM transactions WHERE source = ? ORDER BY amount_minor', [
        'reconcile',
      ]);
      expect(rows).toEqual([
        { category_id: 'cat_transportation', amount_minor: 4_000, source: 'reconcile', transaction_date: '2026-12-05' },
        { category_id: 'cat_untracked', amount_minor: 60_000, source: 'reconcile', transaction_date: '2026-12-05' },
      ]);
      // The count's own entries belong to it: money on hand is exactly what was counted.
      expect(await onHand()).toMatchObject({ kind: 'counted', amountMinor: 216_000 });
    });

    it('asks to count again for a large gap, and saves once confirmed; a second tap writes nothing', async () => {
      await places();
      await check(100_000, 0);
      at('2026-12-02');
      const start = await habit.pocketCheckStart(noContext);
      const input = {
        checkId: start.checkId,
        counts: [
          { placeId: 'cash', amountMinor: 10_000 },
          { placeId: 'bkash', amountMinor: 0 },
        ],
        expectedMinor: 100_000,
        parts: [],
        extra: null,
        confirmedRecheck: false,
      };
      await expect(habit.savePocketCheck(input)).rejects.toMatchObject({ code: 'NEEDS_RECHECK' });
      expect(await count('SELECT count(*) AS n FROM pocket_checks')).toBe(1);
      await expect(habit.savePocketCheck({ ...input, confirmedRecheck: true })).resolves.toMatchObject({ status: 'saved' });
      await expect(habit.savePocketCheck({ ...input, confirmedRecheck: true })).resolves.toMatchObject({ status: 'already_saved' });
      expect(await count("SELECT count(*) AS n FROM transactions WHERE category_id = 'cat_untracked'")).toBe(1);
    });

    it('refuses a count made on stale figures', async () => {
      await places();
      await check(100_000, 0);
      at('2026-12-02');
      const start = await habit.pocketCheckStart(noContext);
      await add('expense', 5_000, '2026-12-02');
      await expect(
        habit.savePocketCheck({
          checkId: start.checkId,
          counts: [{ placeId: 'cash', amountMinor: 95_000 }],
          expectedMinor: start.expectedMinor,
          parts: [],
          extra: null,
          confirmedRecheck: false,
        }),
      ).rejects.toMatchObject({ code: 'CHANGED_ELSEWHERE' });
    });

    it('undoes a count with its snapshots, entries and loan as one action', async () => {
      await places();
      await check(100_000, 0);
      at('2026-12-02');
      const start = await habit.pocketCheckStart(noContext);
      const saved = await habit.savePocketCheck({
        checkId: start.checkId,
        counts: [
          { placeId: 'cash', amountMinor: 60_000 },
          { placeId: 'bkash', amountMinor: 0 },
        ],
        expectedMinor: 100_000,
        parts: [{ kind: 'lent', partyName: '  Rahim ', amountMinor: 30_000 }],
        extra: null,
        confirmedRecheck: true,
      });
      expect(await count("SELECT count(*) AS n FROM iou_entries WHERE kind = 'lent' AND deleted_at IS NULL")).toBe(1);
      expect(await db.executor.getFirst('SELECT name FROM parties')).toEqual({ name: 'Rahim' });
      // A loan recorded from Pocket Check: money on hand is still the count (SRS §17 M5).
      expect(await onHand()).toMatchObject({ kind: 'counted', amountMinor: 60_000 });

      await habit.undo(saved.undoGroupId as string);
      expect(await count('SELECT count(*) AS n FROM pocket_checks WHERE deleted_at IS NULL')).toBe(1);
      expect(await count("SELECT count(*) AS n FROM transactions WHERE source = 'reconcile' AND deleted_at IS NULL")).toBe(0);
      expect(await count('SELECT count(*) AS n FROM iou_entries WHERE deleted_at IS NULL')).toBe(0);
      expect(await onHand()).toMatchObject({ kind: 'counted', amountMinor: 100_000 });
      await expect(habit.undo(saved.undoGroupId as string)).rejects.toMatchObject({ code: 'CANNOT_UNDO' });
    });

    it('keeps money on hand right through a backdated entry, and offers it against the untracked amount', async () => {
      await places();
      at('2026-12-01');
      await check(100_000, 0);
      at('2026-12-05', '20:00:00');
      await check(60_000, 0, { expectedMinor: 100_000, confirmedRecheck: true });
      expect(await onHand()).toMatchObject({ amountMinor: 60_000 });

      // Saved on the 6th, dated the 3rd: inside the counted week. Money on hand does not move.
      at('2026-12-06');
      const late = await add('expense', 15_000, '2026-12-03');
      expect(await onHand()).toMatchObject({ amountMinor: 60_000 });
      const { offers } = await habit.pocketCheckStart(noContext);
      expect(offers).toEqual([expect.objectContaining({ transactionId: late, amountMinor: 15_000, reduceByMinor: 15_000 })]);

      const applied = await habit.applyOffer(offers[0] as (typeof offers)[number]);
      expect(await db.executor.getFirst("SELECT amount_minor FROM transactions WHERE category_id = 'cat_untracked'")).toEqual({ amount_minor: 25_000 });
      expect((await habit.pocketCheckStart(noContext)).offers).toEqual([]);
      await habit.undo(applied.undoGroupId);
      expect(await db.executor.getFirst("SELECT amount_minor FROM transactions WHERE category_id = 'cat_untracked'")).toEqual({ amount_minor: 40_000 });
    });

    it('offers more money than expected as income or as money not counted before', async () => {
      await places();
      await check(50_000, 0);
      at('2026-12-02');
      await check(80_000, 0, { expectedMinor: 50_000, extra: 'income', confirmedRecheck: true });
      expect(await db.executor.getFirst("SELECT type, amount_minor, source FROM transactions WHERE source = 'reconcile'")).toEqual({
        type: 'income',
        amount_minor: 30_000,
        source: 'reconcile',
      });
      at('2026-12-03');
      await check(90_000, 0, { expectedMinor: 80_000, extra: 'not_counted_before', confirmedRecheck: true });
      expect(await count("SELECT count(*) AS n FROM transactions WHERE source = 'reconcile'")).toBe(1);
    });

    it('records "Got it back" against money lent', async () => {
      await places();
      await check(100_000, 0);
      at('2026-12-02');
      await check(50_000, 0, { expectedMinor: 100_000, confirmedRecheck: true, parts: [{ kind: 'lent', partyName: 'Rahim', amountMinor: 50_000 }] });
      let plan = await habit.plan({ ...noContext, subscriptionsCheckedOn: null });
      expect(plan.lent).toEqual([expect.objectContaining({ name: 'Rahim', outstandingMinor: 50_000 })]);
      at('2026-12-03');
      await habit.recordRepaid(plan.lent[0]?.partyId as string, 20_000, 'repay-1');
      plan = await habit.plan({ ...noContext, subscriptionsCheckedOn: null });
      expect(plan.lent[0]?.outstandingMinor).toBe(30_000);
      expect(await onHand()).toMatchObject({ amountMinor: 70_000 });
    });

    it('never offers Untracked in the manual picker and never merges into it', async () => {
      const categories = await db.executor.getAll<{ id: string }>("SELECT id FROM categories WHERE id = 'cat_untracked'");
      expect(categories).toHaveLength(1);
      const { chips } = await habit.pocketCheckStart(noContext);
      expect(chips.map((chip) => chip.id)).not.toContain('cat_untracked');
    });
  });

  describe('Aaj Koto?', () => {
    it('says "not enough data yet" with under 14 days of history', async () => {
      at('2026-12-01');
      await add('income', 3_000_000, '2026-12-01');
      at('2026-12-10');
      const home = await habit.home({ ...noContext, pocketCheckDay: 5 });
      expect(home.todayNumber).toMatchObject({ kind: 'not_enough_data', needs: ['history', 'income_date', 'money_on_hand'] });
    });

    it('divides money on hand less bills by the days to the next income, rounded down to ৳10', async () => {
      // Salary on the 1st for three months: a regular cycle, next on 1 January.
      for (const month of ['09', '10', '11']) await add('income', 3_000_000, `2026-${month}-01`);
      at('2026-12-01');
      await add('income', 3_000_000, '2026-12-01');
      await bills.addBill({
        id: 'rent',
        origin: 'manual',
        name: 'Rent',
        amountMinor: 900_000,
        categoryId: 'cat_housing',
        merchant: null,
        frequency: 'monthly',
        intervalDays: null,
        nextDueDate: '2026-12-20',
        isVariable: false,
        remindDaysBefore: 3,
      });
      await places();
      at('2026-12-11', '09:00:00');
      await check(1_500_000, 0);
      at('2026-12-11', '10:00:00');
      await add('expense', 12_000, '2026-12-11');
      await add('expense', 50_000, '2026-12-11', 'cat_healthcare');

      const home = await habit.home({ ...noContext, pocketCheckDay: 5 });
      const number = home.todayNumber;
      if (number.kind !== 'ready') throw new Error(`expected ready, got ${number.kind}`);
      // On hand ৳15,000 − ৳120 − ৳500 = ৳14,380; the everyday ৳120 is added back for the base.
      expect(number.baseMinor).toBe(1_450_000);
      expect(number.reservedMinor).toBe(900_000);
      expect(number.days).toBe(21);
      // (৳14,500 − ৳9,000) ÷ 21 = ৳261.9 → ৳260; less today's ৳120.
      expect(number.allowanceMinor).toBe(26_000);
      expect(number.todayMinor).toBe(14_000);
      expect(number.reserved).toEqual([expect.objectContaining({ kind: 'bill', name: 'Rent', amountMinor: 900_000, dueDate: '2026-12-20' })]);
      expect(number.nothingSpare).toBe(false);
    });

    it('says income is later than usual instead of dividing by a negative number', async () => {
      for (const month of ['09', '10', '11']) await add('income', 3_000_000, `2026-${month}-01`);
      at('2026-12-03');
      await places();
      await check(100_000, 0);
      const home = await habit.home({ ...noContext, pocketCheckDay: 5 });
      expect(home.todayNumber).toEqual({ kind: 'income_late', expectedDate: '2026-12-01' });
      // A hand-set date wins.
      const handSet = await habit.home({ ...noContext, handSetIncomeDate: '2026-12-08', pocketCheckDay: 5 });
      expect(handSet.todayNumber).toMatchObject({ kind: 'ready', days: 5 });
    });
  });

  describe('Beton Din 60', () => {
    async function salaried() {
      for (const month of ['09', '10', '11']) await add('income', 3_000_000, `2026-${month}-01`);
      at('2026-12-01');
      return add('income', 3_000_000, '2026-12-01');
    }

    it('shows the split card for a usual income, proposes starter pots, and allocations sum to the income', async () => {
      const income = await salaried();
      const home = await habit.home({ ...noContext, pocketCheckDay: 5 });
      expect(home.card).toEqual({ kind: 'split', incomeId: income, amountMinor: 3_000_000, date: '2026-12-01', stale: false });

      const start = await habit.splitStart(income, noContext);
      expect(start.starter).toBe(true);
      expect(start.pots.map((pot) => pot.kind)).toEqual(['bills', 'family', 'personal']);
      expect(start.prefill.reduce((sum, item) => sum + item.amountMinor, 0)).toBe(3_000_000);

      const newPots = start.pots.map((pot) => ({ id: pot.id, kind: pot.kind, name: pot.kind }));
      const [bills, family, personal] = start.pots;
      if (bills === undefined || family === undefined || personal === undefined) throw new Error('pots');
      await expect(
        habit.saveSplit({
          incomeTransactionId: income,
          incomeAmountMinor: 3_000_000,
          newPots,
          allocations: [
            { potId: bills.id, amountMinor: 1_000_000 },
            { potId: personal.id, amountMinor: 1_000_000 },
          ],
        }),
      ).rejects.toMatchObject({ code: 'SUM_MISMATCH' });
      expect(await count('SELECT count(*) AS n FROM pots')).toBe(0);

      const saved = await habit.saveSplit({
        incomeTransactionId: income,
        incomeAmountMinor: 3_000_000,
        newPots,
        allocations: [
          { potId: bills.id, amountMinor: 1_450_000 },
          { potId: family.id, amountMinor: 500_000 },
          { potId: personal.id, amountMinor: 1_050_000 },
        ],
      });
      expect(await count('SELECT sum(amount_minor) AS n FROM pot_allocations')).toBe(3_000_000);
      expect((await habit.home({ ...noContext, pocketCheckDay: 5 })).card).toBeNull();

      // Undo removes the split and the pots it created, together.
      await habit.undo(saved.undoGroupId);
      expect(await count('SELECT count(*) AS n FROM pot_allocations')).toBe(0);
      expect(await count('SELECT count(*) AS n FROM pots WHERE archived_at IS NULL')).toBe(0);
    });

    it('marks a split out of date when the income is edited, and hides it while the income is deleted', async () => {
      const income = await salaried();
      await habit.addPot({ id: 'p-personal', name: 'Me', kind: 'personal' });
      await habit.addPot({ id: 'p-family', name: 'Family', kind: 'family' });
      await habit.saveSplit({
        incomeTransactionId: income,
        incomeAmountMinor: 3_000_000,
        allocations: [
          { potId: 'p-family', amountMinor: 500_000 },
          { potId: 'p-personal', amountMinor: 2_500_000 },
        ],
      });
      const snapshot = await db.executor.getFirst<{ updated_at: string }>('SELECT updated_at FROM transactions WHERE id = ?', [income]);
      at('2026-12-02');
      await transactions.update({
        id: income,
        expectedUpdatedAt: snapshot?.updated_at,
        type: 'income',
        amountMinor: 3_200_000,
        categoryId: 'cat_salary',
        transactionDate: '2026-12-01',
        merchant: null,
        description: null,
        notes: null,
      });
      const home = await habit.home({ ...noContext, pocketCheckDay: 5 });
      expect(home.card).toMatchObject({ kind: 'split', incomeId: income, stale: true, amountMinor: 3_200_000 });
      // Nothing moved by itself.
      expect(await count('SELECT sum(amount_minor) AS n FROM pot_allocations')).toBe(3_000_000);
      await expect(
        habit.saveSplit({
          incomeTransactionId: income,
          incomeAmountMinor: 3_000_000,
          allocations: [{ potId: 'p-personal', amountMinor: 3_000_000 }],
        }),
      ).rejects.toMatchObject({ code: 'INCOME_CHANGED' });

      const after = await db.executor.getFirst<{ updated_at: string }>('SELECT updated_at FROM transactions WHERE id = ?', [income]);
      const deleted = await transactions.delete(income, after?.updated_at as string);
      expect((await habit.plan({ ...noContext, subscriptionsCheckedOn: null })).split).toBeNull();
      await transactions.undo(deleted.undoId);
      expect((await habit.plan({ ...noContext, subscriptionsCheckedOn: null })).split).toMatchObject({ incomeId: income, stale: true });
    });

    it('reserves each pot once: the larger of its unspent plan and its linked bills', async () => {
      const income = await salaried();
      await habit.addPot({ id: 'p-bills', name: 'Bills', kind: 'bills' });
      await habit.addPot({ id: 'p-personal', name: 'Me', kind: 'personal' });
      await bills.addBill({
        id: 'net',
        origin: 'manual',
        name: 'Internet',
        amountMinor: 120_000,
        categoryId: 'cat_utilities',
        merchant: null,
        frequency: 'monthly',
        intervalDays: null,
        nextDueDate: '2026-12-10',
        isVariable: false,
        remindDaysBefore: 3,
      });
      await habit.linkToPot('p-bills', { recurringId: 'net' });
      await habit.saveSplit({
        incomeTransactionId: income,
        incomeAmountMinor: 3_000_000,
        allocations: [
          { potId: 'p-bills', amountMinor: 200_000 },
          { potId: 'p-personal', amountMinor: 2_800_000 },
        ],
      });
      await places();
      at('2026-12-05');
      await check(1_000_000, 0);
      const number = (await habit.home({ ...noContext, pocketCheckDay: 5 })).todayNumber;
      if (number.kind !== 'ready') throw new Error(number.kind);
      // Unspent plan ৳2,000 beats the linked internet bill ৳1,200; the bill is not counted twice.
      expect(number.reserved).toEqual([expect.objectContaining({ kind: 'pot', potId: 'p-bills', amountMinor: 200_000, basis: 'unspent' })]);
    });
  });

  describe('cards', () => {
    it('shows Pocket Check on the chosen evening; dismissing changes no ledger data', async () => {
      // 2026-12-04 is a Friday.
      at('2026-12-04', '17:30:00');
      let home = await habit.home({ ...noContext, pocketCheckDay: 5 });
      expect(home.card).toEqual({ kind: 'pocket_check', lastCheckDate: null });
      const before = await count('SELECT count(*) AS n FROM transactions');
      await habit.dismissCard('pocket_check:2026-12-04');
      home = await habit.home({ ...noContext, pocketCheckDay: 5 });
      expect(home.card).toBeNull();
      expect(await count('SELECT count(*) AS n FROM transactions')).toBe(before);
      at('2026-12-04', '10:00:00');
      await expect(habit.dismissCard('anything')).rejects.toBeInstanceOf(HabitError);
    });
  });
  describe('beta report', () => {
    it('counts use without amounts', async () => {
      at('2026-12-10');
      await add('expense', 50_000, '2026-12-09');
      await add('expense', 30_000, '2026-12-10');
      await add('expense', 10_000, '2026-10-01');
      const usage = await habit.betaUsage();
      expect(usage.counts).toEqual({ entries: 2, checks: 0, splits: 0, billsPaid: 0, reconcileMinor: 0, expenseMinor: 80_000 });
      expect(usage.schemaVersion).toBe(14);
    });
  });
});
