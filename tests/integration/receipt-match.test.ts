import { configureConnection } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { seedDefaultCategories } from '@/db/seed';
import { createReceiptMatchService, type MatchChoice, type ReceiptMatchService } from '@/services/receipt-match-service';
import { createReceiptService } from '@/services/receipt-service';
import { createShoppingService, type ShoppingService } from '@/services/shopping-service';
import { createTransactionService, type TransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

type Line = readonly [name: string, quantity: number | null, totalMinor: number, discountMinor?: number];

describe('receipt lines and items (P5 step 2)', () => {
  let db: TestDatabase;
  let shopping: ShoppingService;
  let match: ReceiptMatchService;
  let transactions: TransactionService;
  let now: Date;
  let ids: number;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await migrate(db.executor);
    await seedDefaultCategories(db.executor);
    now = new Date(2026, 11, 10, 18);
    ids = 0;
    const deps = { db: db.executor, newId: () => `id-${String(++ids).padStart(4, '0')}`, clock: () => now };
    shopping = createShoppingService(deps);
    match = createReceiptMatchService(deps);
    transactions = createTransactionService(deps);
  });
  afterEach(() => db.close());

  const day = (n: number) => {
    now = new Date(2026, 11, n, 18);
  };
  async function scan(id: string, date: string, lines: readonly Line[], merchant = 'Test Shop') {
    const totalMinor = lines.reduce((sum, line) => sum + line[2] - (line[3] ?? 0), 0);
    const receipts = createReceiptService({
      db: db.executor,
      newId: () => `${id}-n${++ids}`,
      keepImages: () => false,
      clock: () => now,
      imageStore: { persist: async () => [], remove: async () => undefined, discard: async () => undefined },
    });
    const saved = await receipts.save({
      receiptId: id,
      transactionId: `${id}-t`,
      merchant,
      receiptDate: date,
      categoryId: 'cat_groceries',
      items: lines.map(([name, quantity, total, discountMinor], index) => ({ id: `${id}-${index}`, name, quantity, unitPriceMinor: null, totalMinor: total, discountMinor })),
      subtotalMinor: null,
      taxMinor: null,
      discountMinor: lines.reduce((sum, line) => sum + (line[3] ?? 0), 0) || null,
      roundingMinor: null,
      totalMinor,
      ocrStatus: 'completed',
      rawOcrText: null,
      images: [],
    });
    await match.matchSure(id);
    return saved;
  }
  const add = async (text: string) => {
    const result = await shopping.add(text);
    if (result.status !== 'added') throw new Error('expected a new row');
    return { rowId: result.rowId, itemId: result.item.id };
  };
  const itemBy = async (builtinKey: string) => (await shopping.items()).items.find((entry) => entry.item.builtinKey === builtinKey);
  const purchasesOf = async (builtinKey: string) => {
    const found = await itemBy(builtinKey);
    return found === undefined ? [] : (await shopping.item(found.item.id)).purchases;
  };
  const groups = async (id: string | null) => Object.fromEntries((await match.view(id)).groups.map((group) => [group.printed, group]));
  const yes = (group: { key: string; item: { itemId: string | null; builtinKey: string | null } | null } | undefined): { key: string; choice: MatchChoice } => {
    if (group?.item == null) throw new Error('nothing to say yes to');
    return { key: group.key, choice: { kind: 'offer', itemId: group.item.itemId, builtinKey: group.item.builtinKey } };
  };

  it('matches exact names alone, only guesses the rest, and changes no spending', async () => {
    await scan('r1', '2026-12-10', [['Potato', 1.16, 9860], ['Brown Eggs 12pcs Box', 2, 46000], ['Toy car', 1, 5000]]);
    expect(await groups('r1')).toMatchObject({
      Potato: { status: 'matched', item: { builtinKey: 'potato' } },
      'Brown Eggs 12pcs Box': { status: 'guess', item: { builtinKey: 'egg' } },
      'Toy car': { status: 'unknown', item: null },
    });
    expect(await purchasesOf('potato')).toMatchObject([{ boughtOn: '2026-12-10', amount: { base: 1160, unit: 'kg' }, paidMinor: 9860, merchant: 'Test Shop', receiptId: 'r1' }]);
    expect(await itemBy('egg')).toBeUndefined();
    expect(await db.executor.getFirst('SELECT count(*) AS n, sum(amount_minor) AS total FROM transactions')).toEqual({ n: 1, total: 60860 });
  });

  it('marks only guesses that cannot be another product for "Yes to all" (D-239)', async () => {
    await scan('r1', '2026-12-10', [['Egg Noodles 4 Pack', 1, 14000], ['Brown Eggs 12pcs Box', 1, 23000], ['Onion Big', 1.2, 7250], ['Potato', 1, 5000]]);
    const all = await groups('r1');
    expect(Object.entries(all).map(([name, group]) => [name, group.status, group.clear])).toEqual(
      expect.arrayContaining([['Egg Noodles 4 Pack', 'guess', false], ['Brown Eggs 12pcs Box', 'guess', true], ['Onion Big', 'guess', true], ['Potato', 'matched', false]]),
    );
  });

  it('remembers an answer for the next receipt and for earlier ones', async () => {
    await scan('r1', '2026-12-01', [['Brown Eggs 12pcs Box', 1, 23000]]);
    await scan('r2', '2026-12-05', [['Brown Eggs 12pcs Box', 2, 46000]]);
    const group = (await groups('r2'))['Brown Eggs 12pcs Box'];
    await match.confirm({ receiptId: 'r2', answers: [yes(group)] });
    expect((await purchasesOf('egg')).map((purchase) => [purchase.boughtOn, purchase.amount?.base, purchase.gapDays])).toEqual([['2026-12-05', 24, 4], ['2026-12-01', 12, null]]);
    await scan('r3', '2026-12-09', [['BROWN EGGS 6 pcs', 1, 12000]]);
    expect(await purchasesOf('egg')).toHaveLength(3);
    expect(await match.countOpen()).toBe(0);
  });

  it('matches other wordings of a confirmed item, earlier and later, and undoes them together (D-306)', async () => {
    await scan('r1', '2026-12-01', [['ABC Onion Local', 1, 5000], ['SHW Onion Big', 1, 6000], ['Onion Powder', 1, 7000]]);
    await scan('r2', '2026-12-05', [['ABC Onion Big', 1, 5500]]);
    expect((await groups('r1'))['ABC Onion Local']?.status).toBe('guess');
    const confirmed = await match.confirm({ receiptId: 'r2', answers: [yes((await groups('r2'))['ABC Onion Big'])] });
    expect(await groups('r1')).toMatchObject({ 'ABC Onion Local': { status: 'matched' }, 'SHW Onion Big': { status: 'guess' }, 'Onion Powder': { status: 'guess' } });
    await scan('r3', '2026-12-08', [['ABC Onlon Big', 1, 5200]]);
    expect((await groups('r3'))['ABC Onlon Big']).toMatchObject({ status: 'matched', item: { builtinKey: 'onion' } });

    await match.undoConfirm(confirmed);
    expect((await groups('r1'))['ABC Onion Local']?.status).toBe('guess');
    expect((await groups('r2'))['ABC Onion Big']?.status).toBe('guess');
  });

  it('keeps asking about wordings once the user gave one of them to something else (D-306)', async () => {
    await scan('r1', '2026-12-01', [['ABC Onion Big', 1, 5000], ['ABC Onion Local', 1, 6000]]);
    const first = await groups('r1');
    await match.confirm({
      receiptId: 'r1',
      answers: [yes(first['ABC Onion Big']), { key: first['ABC Onion Local']?.key ?? '', choice: { kind: 'name', name: 'Deshi peyaj small' } }],
    });
    await scan('r2', '2026-12-05', [['ABC Onion Big', 1, 5000], ['ABC Onion Red', 1, 5500]]);
    expect(await groups('r2')).toMatchObject({ 'ABC Onion Big': { status: 'matched' }, 'ABC Onion Red': { status: 'guess' } });
  });

  it('never gives a misread name to the item of another misread name (D-305)', async () => {
    await scan('r1', '2026-12-01', [['ABC 0nion Big', 1, 5000]]);
    await match.confirm({ receiptId: 'r1', answers: [yes((await groups('r1'))['ABC 0nion Big'])] });
    await scan('r2', '2026-12-05', [['ABC P0tato Big', 1, 5000], ['ABC Onion Big', 1, 5000]]);
    expect(await groups('r2')).toMatchObject({ 'ABC P0tato Big': { status: 'guess', item: { builtinKey: 'potato' } }, 'ABC Onion Big': { status: 'matched', item: { builtinKey: 'onion' } } });
  });

  it('joins a tick of the same day or a day away, never one further off', async () => {
    day(9);
    const eggs = await add('eggs 6');
    await shopping.tick(eggs.rowId);
    day(10);
    await scan('r1', '2026-12-10', [['Eggs 12pcs', 1, 23000], ['Eggs', 1, 1200]]);
    // Two lines and a tick the day before: one shopping day.
    expect((await itemBy('egg'))?.times).toBe(1);
    expect((await purchasesOf('egg')).map((purchase) => purchase.boughtOn)).toEqual(['2026-12-09', '2026-12-09']);

    day(20);
    await scan('r2', '2026-12-12', [['Eggs 12pcs', 1, 23000]]);
    expect((await itemBy('egg'))?.times).toBe(2);
  });

  it('gives a tick back its own amount when the receipt is deleted, and joins again on Undo', async () => {
    const eggs = await add('eggs 6');
    await shopping.tick(eggs.rowId);
    const saved = await scan('r1', '2026-12-10', [['Eggs 12pcs', 1, 23000], ['Potato', 2.5, 20000]]);
    expect(await purchasesOf('egg')).toMatchObject([{ amount: { base: 12 }, paidMinor: 23000 }]);

    const { undoId } = await transactions.delete('r1-t', saved.savedAt ?? '');
    expect(await purchasesOf('egg')).toMatchObject([{ amount: { base: 6 }, paidMinor: null, merchant: null, receiptId: null }]);
    expect(await purchasesOf('potato')).toEqual([]);
    expect((await itemBy('potato'))?.times).toBe(0);

    await transactions.undo(undoId);
    expect(await purchasesOf('egg')).toMatchObject([{ amount: { base: 12 }, paidMinor: 23000 }]);
    expect(await purchasesOf('potato')).toHaveLength(1);
  });

  it('lets a new scan join a tick whose first receipt was deleted', async () => {
    const eggs = await add('eggs 6');
    await shopping.tick(eggs.rowId);
    const saved = await scan('r1', '2026-12-10', [['Eggs 12pcs', 1, 23000]]);
    await transactions.delete('r1-t', saved.savedAt ?? '');
    await scan('r2', '2026-12-10', [['Eggs 12pcs', 1, 23500]]);
    expect(await purchasesOf('egg')).toMatchObject([{ paidMinor: 23500, receiptId: 'r2' }]);
  });

  it('takes bought rows off the list, keeps rows added later, and undoes it all', async () => {
    day(8);
    const eggs = await add('eggs 6');
    const potato = await add('potato 2 kg');
    const soap = await add('soap');
    await shopping.tick(potato.rowId);
    day(10);
    await scan('r1', '2026-12-09', [['Potato', 2, 20000], ['Brown Eggs 12pcs Box', 1, 23000], ['Milk 1L', 1, 9000]]);
    const milk = await add('milk');
    const confirmed = await match.confirm({ receiptId: 'r1', answers: [yes((await groups('r1'))['Brown Eggs 12pcs Box'])] });
    expect(confirmed.rows).toEqual([{ id: eggs.rowId, was: 'open' }, { id: potato.rowId, was: 'ticked' }]);
    expect((await shopping.list()).open.map((row) => row.id)).toEqual([soap.rowId, milk.rowId]);
    expect((await shopping.list()).ticked).toEqual([]);

    await match.undoConfirm(confirmed);
    const list = await shopping.list();
    expect(list.open.map((row) => row.id)).toEqual([eggs.rowId, soap.rowId, milk.rowId]);
    expect(list.ticked.map((row) => row.id)).toEqual([potato.rowId]);
    expect(await purchasesOf('egg')).toEqual([]);
    expect((await groups('r1'))['Brown Eggs 12pcs Box']?.status).toBe('guess');
  });

  it('moves a wrong match to another item, reopens the row it closed, and keeps the own tick', async () => {
    day(8);
    const eggs = await add('eggs 6');
    const milk = await add('milk 1 l');
    await shopping.tick(milk.rowId);
    await scan('r1', '2026-12-08', [['Eggs', 1, 1200], ['Milk 2L', 1, 18000]]);
    await match.confirm({ receiptId: 'r1', answers: [] });
    const before = await groups('r1');
    const moved = await match.confirm({
      receiptId: null,
      answers: [
        { key: before.Eggs?.key ?? '', choice: { kind: 'name', name: 'Duck eggs' } },
        { key: before['Milk 2L']?.key ?? '', choice: { kind: 'leave' } },
      ],
    });
    expect((await shopping.list()).open.map((row) => row.id)).toEqual([eggs.rowId]);
    expect(await purchasesOf('duck-egg')).toHaveLength(1);
    expect(await purchasesOf('milk')).toMatchObject([{ source: 'tick', amount: { base: 1000 }, paidMinor: null }]);
    expect((await groups('r1'))['Milk 2L']?.status).toBe('left');
    await match.matchSure(null);
    expect((await groups('r1'))['Milk 2L']?.status).toBe('left');

    await match.undoConfirm(moved);
    expect(await groups('r1')).toMatchObject({ Eggs: { status: 'matched', item: { builtinKey: 'egg' } }, 'Milk 2L': { status: 'matched', item: { builtinKey: 'milk' } } });
    expect(await purchasesOf('milk')).toMatchObject([{ source: 'tick', amount: { base: 2000 }, paidMinor: 18000 }]);
  });

  it('counts one purchase when the row is ticked after the scan, and keeps the receipt on untick', async () => {
    const eggs = await add('eggs 6');
    await scan('r1', '2026-12-10', [['Eggs 12pcs', 1, 23000]]);
    await shopping.tick(eggs.rowId);
    expect(await purchasesOf('egg')).toMatchObject([{ source: 'tick', receiptId: 'r1' }]);
    await shopping.untick(eggs.rowId);
    expect(await purchasesOf('egg')).toMatchObject([{ source: 'receipt', receiptId: 'r1' }]);
    await shopping.tick(eggs.rowId);
    expect(await purchasesOf('egg')).toHaveLength(1);
  });

  it('moves printed names with a merge and brings them back with Undo', async () => {
    await scan('r1', '2026-12-10', [['Radhuni Masala Mix', 1, 9000]]);
    const key = (await groups('r1'))['Radhuni Masala Mix']?.key ?? '';
    await match.confirm({ receiptId: null, answers: [{ key, choice: { kind: 'name', name: 'Radhuni masala' } }] });
    const other = (await match.lineItems('r1')).get('r1-0')?.itemId ?? '';
    const { itemId: keep } = await add('Spice mix');
    const { undoGroupId } = await shopping.merge(keep, other);
    expect((await match.lineItems('r1')).get('r1-0')?.itemId).toBe(keep);
    await scan('r2', '2026-12-10', [['Radhuni Masala Mix', 1, 9000]]);
    expect((await match.lineItems('r2')).get('r2-0')?.itemId).toBe(keep);
    await shopping.undo(undoGroupId);
    expect((await match.lineItems('r1')).get('r1-0')?.itemId).toBe(other);
  });

  it('reads earlier receipts in one go and skips discounts', async () => {
    const lines: Line[] = [['ABC Onion Big', 1.25, 7250], ['ABC Potato New', 1.1, 9350], ['ABC Carrot China', 0.7, 15400], ['Discount', null, -500]];
    await scan('r1', '2026-12-01', lines);
    await scan('r2', '2026-12-05', lines);
    const view = await match.view(null);
    expect(view.groups.map((group) => [group.printed, group.lines, group.status])).toEqual([
      ['ABC Onion Big', 2, 'guess'],
      ['ABC Potato New', 2, 'matched'],
      ['ABC Carrot China', 2, 'guess'],
    ]);
    const confirmed = await match.confirm({ receiptId: null, answers: view.groups.filter((group) => group.status === 'guess').map(yes) });
    expect(confirmed.names).toHaveLength(2);
    expect(confirmed.rows).toEqual([]);
    expect((await itemBy('onion'))?.times).toBe(2);
  });

  it('reports exactly the receipt lines behind an item, and changes no total (D-232 to D-235)', async () => {
    await scan('r1', '2026-10-10', [['Potato', 2.5, 20_000], ['Toy car', 1, 5_000]]);
    await scan('r2', '2026-11-10', [['Potato', 1.25, 11_250], ['Onion', 1, 12_000]], 'Other Shop');
    await scan('r3', '2026-12-05', [['Potato', 0.5, 5_000], ['Potato', 0.5, 5_000]]);
    await scan('old', '2026-01-05', [['Potato', 1, 7_000]]);
    day(8);
    await shopping.tick((await add('potato 1 kg')).rowId);
    await transactions.addManual({ id: 'plain', type: 'expense', amountMinor: 30_000, categoryId: 'cat_groceries', transactionDate: '2026-12-01', merchant: null, description: null, notes: null });
    const spending = () => db.executor.getAll('SELECT category_id, SUM(amount_minor) AS total, count(*) AS n FROM transactions GROUP BY category_id');
    const before = await spending();

    const potato = (await itemBy('potato'))?.item.id ?? '';
    const lines = await db.executor.getFirst<{ total: number }>("SELECT SUM(total_minor) AS total FROM receipt_items WHERE name = 'Potato' AND receipt_id <> 'old'");
    const { report, prices, purchases } = await shopping.report(potato, 'months3');
    expect(report).toMatchObject({ spentMinor: lines?.total, times: 4, pricedTimes: 3, amounts: [{ base: 5750, unit: 'kg' }] });
    expect(prices).toMatchObject({
      unit: 'kg',
      usualMinor: 9_000,
      fromUsualMinor: 1_000,
      points: [{ priceMinor: 8_000 }, { priceMinor: 9_000 }, { priceMinor: 10_000 }],
      last: { date: '2026-12-05', priceMinor: 10_000, printed: ['Potato'] },
      cheapest: { merchant: 'Other Shop', priceMinor: 9_000 },
    });
    expect(purchases.map((purchase) => purchase.receiptId)).toEqual([null, 'r3', 'r3', 'r2', 'r1']);
    expect((await shopping.report(potato, 'year')).report.spentMinor).toBe(48_250);

    const { items, groceries } = await shopping.items();
    expect(items.map((entry) => [entry.item.builtinKey, entry.spentMinor, entry.times])).toEqual([['potato', 41_250, 4], ['onion', 12_000, 1]]);
    // The toy and the entry without a receipt have no item price.
    expect(groceries).toEqual({ explainedMinor: 53_250, totalMinor: 88_250 });
    expect(await spending()).toEqual(before);
    await expect(shopping.report('nope', 'year')).rejects.toThrow('NOT_FOUND');
  });

  it('takes the discount on a line off the price of its item only (D-300)', async () => {
    await scan('r1', '2026-12-05', [['Eggs 12pcs', 2, 46_000, 4_000], ['Potato', 1, 9_000]]);
    expect((await purchasesOf('egg'))[0]).toMatchObject({ paidMinor: 42_000, amount: { base: 24, unit: 'piece' }, printed: 'Eggs 12pcs' });
    expect(await db.executor.getAll('SELECT total_minor, discount_minor FROM receipt_items ORDER BY line_no')).toEqual([
      { total_minor: 46_000, discount_minor: 4_000 },
      { total_minor: 9_000, discount_minor: null },
    ]);
    expect(await db.executor.getFirst('SELECT amount_minor FROM transactions')).toEqual({ amount_minor: 51_000 });
  });

  it('sets a very different price aside until the user says what it is (D-302)', async () => {
    for (const [n, price] of [[1, 47_000], [2, 48_000], [3, 46_000]] as const) await scan(`r${n}`, `2026-12-0${n}`, [['Potato 1kg', 1, price]]);
    await scan('big', '2026-12-04', [['Potato 1kg-2kg Special', 1.5, 205_500]]);
    const potato = (await itemBy('potato'))?.item.id ?? '';
    const left = (await groups(null))['Potato 1kg-2kg Special'];
    await match.confirm({ receiptId: null, answers: [{ key: left?.key ?? '', choice: { kind: 'offer', itemId: potato, builtinKey: null } }] });
    const prices = async (id = potato) => (await shopping.report(id, 'months3')).prices;
    const before = await prices();
    const [odd] = before?.odd ?? [];
    expect(before).toMatchObject({ usualMinor: 47_000, last: { priceMinor: 46_000 }, odd: [{ priceMinor: 137_000, printed: 'Potato 1kg-2kg Special', lineId: 'big-0', ownName: true }] });

    await shopping.setPriceChecked(odd?.purchaseId ?? '', true);
    expect(await prices()).toMatchObject({ odd: [], last: { priceMinor: 137_000 } });
    await shopping.setPriceChecked(odd?.purchaseId ?? '', false);
    expect(await prices()).toEqual(before);
    await expect(shopping.setPriceChecked('nope', true)).rejects.toThrow('NOT_FOUND');

    await expect(match.separate({ lineId: 'big-0', name: 'potato', wholeName: true })).rejects.toThrow('NAME_TAKEN');
    await expect(match.separate({ lineId: 'nope', name: 'Special potato', wholeName: true })).rejects.toThrow('NOT_FOUND');
    const done = await match.separate({ lineId: 'big-0', name: 'Special potato', wholeName: true });
    expect(await prices()).toMatchObject({ odd: [], usualMinor: 47_000 });
    // The next receipt with that name goes to the new item by itself.
    await scan('big2', '2026-12-05', [['Potato 1kg-2kg Special', 1.2, 166_800]]);
    const own = (await shopping.items()).items.find((entry) => entry.item.name === 'Special potato');
    expect(own?.times).toBe(2);
    await match.undoConfirm(done);
    expect(await prices()).toMatchObject({ odd: [{ lineId: 'big-0' }] });
  });

  it('moves only the odd line when normal prices have the same printed name', async () => {
    for (const [n, price] of [[1, 47_000], [2, 48_000], [3, 46_000], [4, 137_000]] as const) await scan(`r${n}`, `2026-12-0${n}`, [['Potato 1kg', 1, price]]);
    const potato = (await itemBy('potato'))?.item.id ?? '';
    expect((await shopping.item(potato)).prices?.odd).toMatchObject([{ lineId: 'r4-0', ownName: false }]);
    await match.separate({ lineId: 'r4-0', name: 'Seed potato', wholeName: false });
    expect((await itemBy('potato'))?.times).toBe(3);
    await scan('r5', '2026-12-05', [['Potato 1kg', 1, 47_500]]);
    expect((await itemBy('potato'))?.times).toBe(4);
  });

  it('compares grocery lines with what counts as groceries: item by item, or the whole entry once the receipt is shared', async () => {
    await scan('r1', '2026-12-05', [['Potato', 1, 9_000], ['Onion', 1, 6_000]]);
    await db.executor.run("UPDATE receipt_items SET category_id = 'cat_shopping' WHERE name = 'Onion'");
    expect((await shopping.items()).groceries).toEqual({ explainedMinor: 9_000, totalMinor: 9_000 });
    await transactions.addManual({ id: 'other', type: 'expense', amountMinor: 6_000, categoryId: 'cat_shopping', transactionDate: '2026-12-05', merchant: null, description: null, notes: null });
    await db.executor.run("INSERT INTO transaction_receipts (id, transaction_id, receipt_id, created_at, updated_at) VALUES ('x', 'other', 'r1', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')");
    expect((await shopping.items()).groceries).toEqual({ explainedMinor: 9_000, totalMinor: 15_000 });
  });

  it('estimates the list from the last price, the own price or the receipt, and says what it does not know (D-236)', async () => {
    await scan('old', '2025-12-01', [['Garlic', 1.5, 30_000]]);
    await scan('r1', '2026-10-10', [['Potato', 2.5, 20_000]]);
    await scan('r2', '2026-12-05', [['Potato', 0.5, 4_500], ['Onion', 1.5, 18_050]]);
    const spending = () => db.executor.getAll('SELECT count(*) AS n, SUM(amount_minor) AS total FROM transactions');
    const before = await spending();
    await add('potato 2 kg');
    await add('garlic 1 kg');
    await add('onion 3 packs');
    const salt = await add('salt');
    expect(await shopping.basket()).toMatchObject({
      lines: [{ price: { source: 'last', totalMinor: 18_000, boughtOn: '2026-12-05', per: { unit: 'kg', priceMinor: 9_000 } } }, { price: null }, { price: null }, { price: null }],
      estimate: { aboutMinor: 18_000, priced: 1, total: 4 },
    });
    await shopping.updateRow(salt.rowId, { amount: null, brand: null, expectedMinor: 4_260 });
    // Bought and scanned: the row now has its real price, not a guess.
    await shopping.tick((await shopping.list()).open.find((row) => row.item.builtinKey === 'potato')?.id ?? '');
    await scan('r3', '2026-12-10', [['Potato', 2.2, 20_900]]);
    const basket = await shopping.basket();
    expect(basket.lines.map((line) => [line.row.item.builtinKey, line.price?.source ?? null, line.price?.totalMinor ?? null])).toEqual([
      ['garlic', null, null],
      ['onion', null, null],
      ['salt', 'own', 4_260],
      ['potato', 'paid', 20_900],
    ]);
    expect(basket.estimate).toEqual({ aboutMinor: 25_200, priced: 2, total: 4 });
    expect((await spending())[0]).toMatchObject({ n: Number((before[0] as { n: number }).n) + 1 });
  });
});
