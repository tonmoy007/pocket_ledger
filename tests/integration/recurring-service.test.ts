import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { createHabitService } from '@/services/habit-service';
import { createRecurringService, RecurringError, type RecurringService } from '@/services/recurring-service';
import { createTransactionService, type TransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

describe('recurring service (M4a, SRS §23.5.15)', () => {
  let db: TestDatabase;
  let now: Date;
  let ids: number;
  let bills: RecurringService;
  let transactions: TransactionService;

  const clock = () => now;
  const newId = () => `id-${++ids}`;
  const at = (date: string) => {
    now = new Date(`${date}T12:00:00`);
  };
  const one = <T>(sql: string, params: (string | number | null)[] = []) => db.executor.getFirst<T>(sql, params);
  const count = async (sql: string, params: (string | number | null)[] = []) =>
    (await db.executor.getFirst<{ n: number }>(sql, params))?.n ?? -1;

  const internet = {
    id: 'bill-net',
    origin: 'manual',
    name: 'Internet',
    amountMinor: 120_000,
    categoryId: 'cat_utilities',
    merchant: 'Link3',
    frequency: 'monthly',
    intervalDays: null,
    nextDueDate: '2026-12-05',
    isVariable: false,
    remindDaysBefore: 3,
  };

  beforeEach(async () => {
    db = createTestDatabase();
    ids = 0;
    at('2026-12-01');
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    bills = createRecurringService({ db: db.executor, newId, clock });
    transactions = createTransactionService({ db: db.executor, newId, clock });
  });

  afterEach(() => db.close());

  it('adds a bill, writes no due date before the lead time, then one card when it comes', async () => {
    await expect(bills.addBill(internet)).resolves.toEqual({ status: 'saved', billId: 'bill-net' });
    await expect(bills.addBill(internet)).resolves.toEqual({ status: 'already_saved', billId: 'bill-net' });
    let overview = await bills.overview(null);
    expect(overview.due).toEqual([]);
    expect(overview.tracked[0]).toMatchObject({ nextDueDate: '2026-12-05', yearlyMinor: 1_440_000 });

    at('2026-12-02');
    overview = await bills.overview(null);
    expect(overview.due).toHaveLength(1);
    expect(overview.due[0]).toMatchObject({ dueDate: '2026-12-05', stage: 'upcoming', daysFromToday: 3, showCard: true, likelyPayment: null });
    await bills.overview(null);
    expect(await count('SELECT count(*) AS n FROM recurring_occurrences')).toBe(1);
  });

  it('Paid records the entry and the due date in one go; a second tap writes nothing; undo reverses both', async () => {
    await bills.addBill(internet);
    at('2026-12-05');
    const [card] = (await bills.overview(null)).due;
    if (card === undefined) throw new Error('no card');
    const versionBefore = await count('SELECT ledger_version AS n FROM ledger_state');

    const paid = await bills.markPaid({ occurrenceId: card.occurrenceId, transactionId: card.payTransactionId });
    expect(paid.status).toBe('paid');
    expect(await one('SELECT type, amount_minor, category_id, merchant, merchant_key, description, transaction_date, source FROM transactions')).toEqual({
      type: 'expense',
      amount_minor: 120_000,
      category_id: 'cat_utilities',
      merchant: 'Link3',
      merchant_key: 'link3',
      description: 'Internet',
      transaction_date: '2026-12-05',
      source: 'recurring',
    });
    expect(await one('SELECT state, transaction_id FROM recurring_occurrences')).toEqual({ state: 'paid', transaction_id: card.payTransactionId });
    expect(await count('SELECT ledger_version AS n FROM ledger_state')).toBeGreaterThan(versionBefore);
    expect(await count('SELECT count(DISTINCT group_id) AS n FROM action_logs WHERE group_id = ?', [paid.undoGroupId])).toBe(1);

    await expect(bills.markPaid({ occurrenceId: card.occurrenceId, transactionId: card.payTransactionId })).resolves.toMatchObject({
      status: 'already_paid',
      undoGroupId: null,
    });
    expect(await count('SELECT count(*) AS n FROM transactions')).toBe(1);

    await bills.undo(paid.undoGroupId as string);
    expect(await one('SELECT state, transaction_id FROM recurring_occurrences')).toEqual({ state: 'open', transaction_id: null });
    expect(await count('SELECT count(*) AS n FROM transactions WHERE deleted_at IS NULL')).toBe(0);
    await expect(bills.undo(paid.undoGroupId as string)).rejects.toMatchObject({ code: 'CANNOT_UNDO' });
  });

  it('Paid, different amount uses the typed amount; the usual amount then follows payments', async () => {
    await bills.addBill({ ...internet, isVariable: true });
    at('2026-12-05');
    const [card] = (await bills.overview(null)).due;
    await bills.markPaid({ occurrenceId: card!.occurrenceId, transactionId: card!.payTransactionId, amountMinor: 135_000 });
    const detail = await bills.detail('bill-net');
    expect(detail.tracked.usual).toMatchObject({ amountMinor: 135_000, basedOn: 1 });
    expect(detail.history[0]).toMatchObject({ dueDate: '2026-12-05', state: 'paid', amountMinor: 135_000, paidOn: '2026-12-05' });
    await expect(bills.markPaid({ occurrenceId: card!.occurrenceId, transactionId: 'x', amountMinor: 0 })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('refuses Paid on a due date that is no longer open', async () => {
    await bills.addBill(internet);
    at('2026-12-05');
    const [card] = (await bills.overview(null)).due;
    await bills.skip(card!.occurrenceId);
    await expect(bills.markPaid({ occurrenceId: card!.occurrenceId, transactionId: 'new' })).rejects.toMatchObject({ code: 'NOT_OPEN' });
    expect(await count('SELECT count(*) AS n FROM transactions')).toBe(0);
  });

  it('Not this time skips without an entry, and undo reopens it', async () => {
    await bills.addBill(internet);
    at('2026-12-04');
    const [card] = (await bills.overview(null)).due;
    const { undoGroupId } = await bills.skip(card!.occurrenceId);
    expect(await one('SELECT state FROM recurring_occurrences')).toEqual({ state: 'skipped' });
    expect((await bills.overview(null)).due).toEqual([]);
    await bills.undo(undoGroupId);
    expect(await one('SELECT state FROM recurring_occurrences')).toEqual({ state: 'open' });
  });

  it('offers an entry already recorded, and links it only on Yes', async () => {
    await bills.addBill(internet);
    at('2026-12-04');
    await transactions.addManual({
      id: 'typed',
      type: 'expense',
      amountMinor: 118_000,
      categoryId: 'cat_utilities',
      transactionDate: '2026-12-04',
      merchant: 'LINK3',
      description: null,
      notes: null,
    });
    const [card] = (await bills.overview(null)).due;
    expect(card?.likelyPayment).toEqual({ transactionId: 'typed', date: '2026-12-04', amountMinor: 118_000 });
    expect(await one('SELECT state FROM recurring_occurrences')).toEqual({ state: 'open' });

    const { undoGroupId } = await bills.linkPayment(card!.occurrenceId, 'typed');
    expect(await one('SELECT state, transaction_id FROM recurring_occurrences')).toEqual({ state: 'paid', transaction_id: 'typed' });
    expect(await count('SELECT count(*) AS n FROM transactions')).toBe(1);
    await bills.undo(undoGroupId);
    expect(await one('SELECT state, transaction_id FROM recurring_occurrences')).toEqual({ state: 'open', transaction_id: null });
    expect(await count('SELECT count(*) AS n FROM transactions WHERE deleted_at IS NULL')).toBe(1);
  });

  it('refuses to link an entry that already pays another due date', async () => {
    await bills.addBill(internet);
    await bills.addBill({ ...internet, id: 'bill-2', name: 'Second', merchant: 'Other' });
    at('2026-12-05');
    const due = (await bills.overview(null)).due;
    const paid = await bills.markPaid({ occurrenceId: due[0]!.occurrenceId, transactionId: due[0]!.payTransactionId });
    await expect(bills.linkPayment(due[1]!.occurrenceId, paid.transactionId)).rejects.toMatchObject({ code: 'NOT_LINKABLE' });
  });

  it('deleting the entry reopens the due date; undoing the delete pays it again', async () => {
    await bills.addBill(internet);
    at('2026-12-05');
    const [card] = (await bills.overview(null)).due;
    const paid = await bills.markPaid({ occurrenceId: card!.occurrenceId, transactionId: card!.payTransactionId });
    const row = await one<{ updated_at: string }>('SELECT updated_at FROM transactions WHERE id = ?', [paid.transactionId]);
    const { undoId } = await transactions.delete(paid.transactionId, row!.updated_at);
    expect(await one('SELECT state, transaction_id FROM recurring_occurrences')).toEqual({ state: 'open', transaction_id: null });
    // The Paid group can no longer be undone: the entry changed after it.
    await expect(bills.undo(paid.undoGroupId as string)).rejects.toBeInstanceOf(RecurringError);

    await transactions.undo(undoId);
    expect(await one('SELECT state, transaction_id FROM recurring_occurrences')).toEqual({ state: 'paid', transaction_id: paid.transactionId });
  });

  it('after a long absence only the newest due date is open; older ones are lapsed, never paid', async () => {
    await bills.addBill({ ...internet, nextDueDate: '2026-12-05' });
    at('2027-03-10');
    const overview = await bills.overview(null);
    expect(overview.due.map((due) => [due.dueDate, due.stage, due.showCard])).toEqual([['2027-03-05', 'overdue', false]]);
    expect(await db.executor.getAll('SELECT due_date, state FROM recurring_occurrences ORDER BY due_date')).toEqual([
      { due_date: '2026-12-05', state: 'lapsed' },
      { due_date: '2027-01-05', state: 'lapsed' },
      { due_date: '2027-02-05', state: 'lapsed' },
      { due_date: '2027-03-05', state: 'open' },
    ]);
  });

  it('ending a bill hides its cards and keeps its history; resuming brings it back', async () => {
    await bills.addBill(internet);
    at('2026-12-04');
    await bills.endBill('bill-net');
    let overview = await bills.overview(null);
    expect(overview.due).toEqual([]);
    expect(overview.ended.map((bill) => bill.id)).toEqual(['bill-net']);
    await bills.resumeBill('bill-net');
    overview = await bills.overview(null);
    expect(overview.due).toHaveLength(1);
  });

  it('editing the due date moves the open due date and keeps paid ones', async () => {
    await bills.addBill(internet);
    at('2026-12-03');
    const before = await bills.detail('bill-net');
    await bills.overview(null);
    const { origin: _origin, ...fields } = internet;
    await expect(bills.updateBill({ ...fields, nextDueDate: '2026-12-10', expectedUpdatedAt: 'stale' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
    });
    await expect(bills.updateBill({ ...fields, expectedUpdatedAt: before.tracked.bill.updatedAt })).resolves.toEqual({ status: 'unchanged' });
    await expect(bills.updateBill({ ...fields, nextDueDate: '2026-12-10', expectedUpdatedAt: before.tracked.bill.updatedAt })).resolves.toEqual({
      status: 'updated',
    });
    expect(await db.executor.getAll('SELECT due_date, state FROM recurring_occurrences ORDER BY due_date')).toEqual([]);
    at('2026-12-07');
    const overview = await bills.overview(null);
    expect(overview.due.map((due) => due.dueDate)).toEqual(['2026-12-10']);
  });

  it('refuses an income category and an unknown one', async () => {
    await expect(bills.addBill({ ...internet, categoryId: 'cat_salary' })).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
    await expect(bills.addBill({ ...internet, categoryId: 'nope' })).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
    await expect(bills.addBill({ ...internet, amountMinor: -1 })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('suggests bills from the history, leaves out tracked and dismissed ones, and reads the income cycle', async () => {
    at('2026-12-01');
    const add = (id: string, date: string, amount: number, merchant: string, categoryId = 'cat_entertainment', type: 'expense' | 'income' = 'expense') =>
      transactions.addManual({ id, type, amountMinor: amount, categoryId, transactionDate: date, merchant, description: null, notes: null });
    for (const [i, date] of ['2026-08-15', '2026-09-15', '2026-10-15', '2026-11-15'].entries()) {
      await add(`n${i}`, date, 80_000, 'Netflix');
      await add(`s${i}`, date.replace('-15', '-01'), 5_000_000, 'Office', 'cat_salary', 'income');
    }
    let overview = await bills.overview(null);
    expect(overview.candidates.map((candidate) => candidate.merchant)).toEqual(['Netflix']);
    expect(overview.income).toMatchObject({ kind: 'regular', nextDate: '2026-12-01' });

    await bills.dismissCandidate(overview.candidates[0]!.key);
    overview = await bills.overview('2026-12-20');
    expect(overview.candidates).toEqual([]);
    expect(overview.income).toMatchObject({ kind: 'hand_set', nextDate: '2026-12-20' });
    await expect(bills.dismissCandidate('other:key')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('keeps reconcile entries out of detection (D-51)', async () => {
    for (const [i, date] of ['2026-08-15', '2026-09-15', '2026-10-15', '2026-11-15'].entries()) {
      await db.executor.run(
        `INSERT INTO transactions (id, type, amount_minor, category_id, merchant, merchant_key, transaction_date, source, created_at, updated_at)
         VALUES (?, 'expense', 80000, 'cat_other', 'Untracked', 'untracked', ?, 'reconcile', 'x', 'x')`,
        [`r${i}`, date],
      );
    }
    expect((await bills.overview(null)).candidates).toEqual([]);
  });

  describe('income that repeats (D-255)', () => {
    const salary = { ...internet, id: 'inc', type: 'income', name: 'Salary', amountMinor: 5_000_000, categoryId: 'cat_salary', merchant: 'Acme Ltd' };

    it('takes only a category that fits, and a bill still takes no income category', async () => {
      await expect(bills.addBill({ ...salary, categoryId: 'cat_utilities' })).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
      await expect(bills.addBill({ ...internet, categoryId: 'cat_salary' })).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
      await expect(bills.addBill(salary)).resolves.toMatchObject({ status: 'saved' });
      expect((await bills.categoriesFor('income')).map((category) => category.id)).toContain('cat_salary');
      expect((await bills.categoriesFor('expense')).map((category) => category.id)).not.toContain('cat_salary');
    });

    it('Received records income, not spending, and Undo takes it back', async () => {
      await bills.addBill(salary);
      at('2026-12-05');
      const [card] = (await bills.overview(null)).due;
      const { undoGroupId } = await bills.markPaid({ occurrenceId: card!.occurrenceId, transactionId: card!.payTransactionId });
      expect(await one('SELECT type, amount_minor, category_id, source FROM transactions')).toEqual({ type: 'income', amount_minor: 5_000_000, category_id: 'cat_salary', source: 'recurring' });
      expect((await bills.overview(null)).income).toMatchObject({ kind: 'repeating', nextDate: '2027-01-05', late: false });
      await bills.undo(undoGroupId as string);
      expect(await count('SELECT count(*) AS n FROM transactions WHERE deleted_at IS NULL')).toBe(0);
      expect((await bills.overview(null)).income).toMatchObject({ kind: 'repeating', nextDate: '2026-12-05' });
    });

    it('offers only income already recorded, never an expense of the same amount', async () => {
      await bills.addBill(salary);
      at('2026-12-05');
      const typed = { amountMinor: 5_000_000, transactionDate: '2026-12-05', merchant: 'Acme Ltd', description: null, notes: null };
      await transactions.addManual({ ...typed, id: 'spent', type: 'expense', categoryId: 'cat_shopping' });
      let [card] = (await bills.overview(null)).due;
      expect(card!.likelyPayment).toBeNull();
      await expect(bills.linkPayment(card!.occurrenceId, 'spent')).rejects.toMatchObject({ code: 'NOT_LINKABLE' });
      await transactions.addManual({ ...typed, id: 'earned', type: 'income', categoryId: 'cat_salary' });
      [card] = (await bills.overview(null)).due;
      expect(card!.likelyPayment).toMatchObject({ transactionId: 'earned' });
      await bills.linkPayment(card!.occurrenceId, 'earned');
      expect((await bills.overview(null)).due).toEqual([]);
    });

    it('sets the next income date and is never money to keep back or a subscription', async () => {
      const habit = createHabitService({ db: db.executor, newId, clock });
      const context = { handSetIncomeDate: null, openingBalance: { amountMinor: 1_000_000, date: '2026-11-01' } };
      await bills.addBill({ ...salary, nextDueDate: '2026-12-25' });
      await bills.addBill({ ...salary, id: 'rent', name: 'Rent received', amountMinor: 500_000, nextDueDate: '2026-12-10' });
      await bills.addBill(internet);
      // The salary is worth more over a year, so the earlier rent does not stand in for it.
      expect((await bills.overview(null)).income).toMatchObject({ kind: 'repeating', name: 'Salary', nextDate: '2026-12-25' });
      await transactions.addManual({ id: 'pay', type: 'income', amountMinor: 1_000_000, categoryId: 'cat_salary', transactionDate: '2026-12-01', merchant: null, description: null, notes: null });
      // Only the internet bill is due before the 25th; the rent coming in is not.
      expect((await habit.splitStart('pay', context)).billsDueMinor).toBe(120_000);
      const plan = await habit.plan({ ...context, subscriptionsCheckedOn: null });
      expect(plan.subscriptions.map((item) => item.name)).toEqual(['Internet']);
    });
  });
});
