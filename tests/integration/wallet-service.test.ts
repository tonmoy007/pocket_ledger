import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import { NO_FILTER, toQuery } from '@/domain/transaction/transaction-query';
import { createHabitService, type HabitService } from '@/services/habit-service';
import { createLoopService, type LoopService } from '@/services/loop-service';
import { createRecurringService } from '@/services/recurring-service';
import { createTransactionService, type TransactionService } from '@/services/transaction-service';
import { createWalletService, type WalletService } from '@/services/wallet-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

/** Wallets with a running balance (D-262 to D-266), on real SQL. */
describe('wallet service', () => {
  let db: TestDatabase;
  let now: Date;
  let ids: number;
  let wallets: WalletService;
  let transactions: TransactionService;
  let habit: HabitService;
  let loop: LoopService;

  const clock = () => now;
  const newId = () => `id-${++ids}`;
  const at = (date: string, time = '12:00:00') => {
    now = new Date(`${date}T${time}`);
  };

  const add = (id: string, amountMinor: number, moneyPlaceId: string | null, extra: Record<string, unknown> = {}) =>
    transactions.addManual({ id, type: 'expense', amountMinor, categoryId: 'cat_food', transactionDate: '2026-12-11', merchant: null, description: null, notes: null, moneyPlaceId, ...extra });

  async function count(cash: number, bkash: number) {
    const start = await habit.pocketCheckStart({ handSetIncomeDate: null, openingBalance: null });
    await habit.savePocketCheck({
      checkId: start.checkId,
      counts: [
        { placeId: 'cash', amountMinor: cash },
        { placeId: 'bkash', amountMinor: bkash },
      ],
      expectedMinor: start.expectedMinor,
      parts: [],
      extra: null,
      confirmedRecheck: false,
    });
  }

  const move = (patch: Record<string, unknown> = {}) => ({ id: 'w1', fromPlaceId: 'bkash', toPlaceId: 'cash', amountMinor: 10_000, date: '2026-12-11', note: null, charge: null, expectedUpdatedAt: null, ...patch });

  async function balances() {
    const overview = await wallets.overview();
    return {
      ...Object.fromEntries(overview.wallets.map((line) => [line.place.id, line.balance.kind === 'counted' ? line.balance.balanceMinor : null])),
      elsewhere: overview.elsewhereMinor,
    };
  }
  const totals = () => db.executor.getFirst<{ n: number; sum: number }>('SELECT COUNT(*) AS n, COALESCE(SUM(amount_minor), 0) AS sum FROM transactions WHERE deleted_at IS NULL', []);

  beforeEach(async () => {
    db = createTestDatabase();
    ids = 0;
    at('2026-12-10');
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    const deps = { db: db.executor, newId, clock };
    wallets = createWalletService(deps);
    transactions = createTransactionService(deps);
    habit = createHabitService(deps);
    loop = createLoopService(deps);
    await wallets.addWallet({ id: 'cash', name: 'Cash', kind: 'cash' });
    await wallets.addWallet({ id: 'bkash', name: 'bKash', kind: 'bkash' });
  });

  afterEach(() => db.close());

  it('has no balance before the first count, then follows every entry, edit, delete and Undo', async () => {
    await add('t0', 5_000, 'cash', { transactionDate: '2026-12-10' });
    expect(await balances()).toEqual({ cash: null, bkash: null, elsewhere: null });
    at('2026-12-10', '13:00:00');
    await count(100_000, 50_000);
    expect(await balances()).toEqual({ cash: 100_000, bkash: 50_000, elsewhere: 0 });

    at('2026-12-11');
    await add('t1', 2_000, 'cash');
    await add('t2', 300, null);
    await add('t3', 40_000, 'bkash', { type: 'income', categoryId: 'cat_salary' });
    expect(await balances()).toEqual({ cash: 98_000, bkash: 90_000, elsewhere: -300 });

    const detail = await createTransactionRepository(db.executor).findDetail('t1');
    if (detail === null) throw new Error('missing');
    expect(detail.moneyPlace).toMatchObject({ id: 'cash', name: 'Cash' });
    const edit = { id: 't1', expectedUpdatedAt: detail.updatedAt, type: 'expense', amountMinor: 2_500, categoryId: 'cat_food', transactionDate: '2026-12-11', merchant: null, description: null, notes: null };
    at('2026-12-11', '12:05:00');
    await transactions.update({ ...edit, moneyPlaceId: 'bkash' });
    expect(await balances()).toEqual({ cash: 100_000, bkash: 87_500, elsewhere: -300 });

    // The next count puts right whatever was not recorded.
    at('2026-12-12');
    await count(60_000, 80_000);
    expect(await balances()).toEqual({ cash: 60_000, bkash: 80_000, elsewhere: 0 });
  });

  it('counts money lent and paid back in its wallet', async () => {
    await count(100_000, 50_000);
    at('2026-12-11');
    const { undoGroupId } = await loop.recordIou({ id: 'i1', kind: 'lent', partyId: null, partyName: 'Rahim', amountMinor: 10_000, date: '2026-12-11', note: null, moneyPlaceId: 'bkash' });
    expect(await balances()).toMatchObject({ bkash: 40_000 });
    await loop.undo(undoGroupId);
    expect(await balances()).toMatchObject({ bkash: 50_000 });
  });

  it('moves money without making income or spending, saves the charge as an expense, and undoes both', async () => {
    await count(100_000, 50_000);
    at('2026-12-11');
    const saved = await wallets.saveTransfer(move({ charge: { transactionId: 'fee', amountMinor: 185, description: 'Charge' } }));
    expect(await balances()).toEqual({ cash: 110_000, bkash: 39_815, elsewhere: 0 });
    expect(await totals()).toEqual({ n: 1, sum: 185 });
    // The same Save pressed twice writes nothing.
    expect(await wallets.saveTransfer(move())).toEqual({ undoGroupId: null });
    expect(await wallets.hasSimilarTransfer({ fromPlaceId: 'bkash', toPlaceId: 'cash', amountMinor: 10_000, date: '2026-12-11' })).toBe(true);
    if (saved.undoGroupId === null) throw new Error('not saved');
    await wallets.undo(saved.undoGroupId);
    expect(await balances()).toEqual({ cash: 100_000, bkash: 50_000, elsewhere: 0 });
    expect(await totals()).toEqual({ n: 0, sum: 0 });
    await expect(wallets.undo(saved.undoGroupId)).rejects.toMatchObject({ code: 'CANNOT_UNDO' });
  });

  it('changes and deletes a move, each with Undo, and refuses an old copy', async () => {
    await count(100_000, 50_000);
    at('2026-12-11');
    await wallets.saveTransfer(move());
    const first = (await wallets.transferStart('w1')).existing;
    if (first === null) throw new Error('missing');
    at('2026-12-11', '12:01:00');
    const changed = await wallets.saveTransfer(move({ amountMinor: 20_000, expectedUpdatedAt: first.updatedAt }));
    expect(await balances()).toMatchObject({ cash: 120_000, bkash: 30_000 });
    await expect(wallets.deleteTransfer('w1', first.updatedAt)).rejects.toMatchObject({ code: 'CHANGED_ELSEWHERE' });
    at('2026-12-11', '12:02:00');
    if (changed.undoGroupId === null) throw new Error('not saved');
    await wallets.undo(changed.undoGroupId);
    expect(await balances()).toMatchObject({ cash: 110_000 });
    const back = (await wallets.transferStart('w1')).existing;
    if (back === null) throw new Error('missing');
    at('2026-12-11', '12:03:00');
    const { undoGroupId } = await wallets.deleteTransfer('w1', back.updatedAt);
    expect(await balances()).toMatchObject({ cash: 100_000, bkash: 50_000 });
    await expect(wallets.transferStart('w1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await wallets.undo(undoGroupId);
    expect(await balances()).toMatchObject({ cash: 110_000, bkash: 40_000 });
  });

  it('refuses a future move, one wallet twice, and a removed wallet', async () => {
    await expect(wallets.saveTransfer(move({ date: '2026-12-11' }))).rejects.toMatchObject({ code: 'DATE_IN_FUTURE' });
    await expect(wallets.saveTransfer(move({ date: '2026-12-10', toPlaceId: 'bkash' }))).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await habit.archivePlace('bkash');
    await expect(wallets.saveTransfer(move({ date: '2026-12-10' }))).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(add('t1', 100, 'bkash', { transactionDate: '2026-12-10' })).rejects.toMatchObject({ code: 'WALLET_NOT_FOUND' });
    await wallets.restoreWallet('bkash');
    await wallets.saveTransfer(move({ date: '2026-12-10' }));
  });

  it('a removed wallet keeps its entries, and what it held shows as not in a wallet', async () => {
    await count(100_000, 50_000);
    at('2026-12-11');
    await add('t1', 1_000, 'bkash');
    await habit.archivePlace('bkash');
    expect(await balances()).toEqual({ cash: 100_000, elsewhere: 49_000 });
    expect((await createTransactionRepository(db.executor).findDetail('t1'))?.moneyPlace).toMatchObject({ id: 'bkash' });
  });

  it('preselects the last used wallet, and for a bill the one that paid it last time', async () => {
    expect((await wallets.choices('expense')).suggestedId).toBeNull();
    const bills = createRecurringService({ db: db.executor, newId, clock });
    await bills.addBill({ id: 'b1', origin: 'manual', name: 'Net', amountMinor: 50_000, categoryId: 'cat_utilities', merchant: null, frequency: 'monthly', intervalDays: null, nextDueDate: '2026-12-10', isVariable: false, remindDaysBefore: 3 });
    const [due] = (await bills.overview(null)).due;
    if (due === undefined) throw new Error('not due');
    const paid = await bills.markPaid({ occurrenceId: due.occurrenceId, transactionId: 'pay', moneyPlaceId: 'bkash' });
    expect(paid.moneyPlaceName).toBe('bKash');
    at('2026-12-10', '14:00:00');
    await add('t1', 100, 'cash', { transactionDate: '2026-12-10' });
    expect((await wallets.choices('expense')).suggestedId).toBe('cash');
    expect((await wallets.choices('expense', 'b1')).suggestedId).toBe('bkash');
  });

  it('lists a wallet newest first and marks what the last count covers', async () => {
    await add('old', 100, 'cash', { transactionDate: '2026-12-10' });
    at('2026-12-10', '13:00:00');
    await count(100_000, 50_000);
    at('2026-12-11');
    await add('new', 200, 'cash');
    at('2026-12-11', '12:01:00');
    await wallets.saveTransfer(move());
    const view = await wallets.wallet('cash');
    expect(view?.rows.map((row) => [row.kind === 'transfer' ? row.transfer.id : row.record.id, row.counts])).toEqual([
      ['w1', true],
      ['new', true],
      ['old', false],
    ]);
    expect(await wallets.wallet('nope')).toBeNull();
  });

  it('filters entries by wallet and by none', async () => {
    await add('a', 100, 'cash', { transactionDate: '2026-12-10' });
    await add('b', 200, null, { transactionDate: '2026-12-10' });
    const idsOf = async (moneyPlaceId: string) =>
      (await createTransactionRepository(db.executor).listPage(toQuery({ ...NO_FILTER, moneyPlaceId }, '2026-12-10'), null, 10)).items.map((item) => item.id);
    expect(await idsOf('cash')).toEqual(['a']);
    expect(await idsOf('none')).toEqual(['b']);
  });
});
