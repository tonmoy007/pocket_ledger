import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { summarizeLedger } from '@/db/backup';
import { createExportRepository } from '@/db/repositories/export-repository';
import { categoryPartsOf } from '@/domain/lines/category-parts';
import type { EntryItemInput } from '@/domain/transaction/entry-items';
import type { ManualEntryInput } from '@/domain/transaction/manual-entry';
import { createEntryItemsService } from '@/services/entry-items-service';
import { createEntryTextService } from '@/services/entry-text-service';
import { createLedgerService, type LedgerService } from '@/services/ledger-service';
import { createLineCategoryService } from '@/services/line-category-service';
import { createReceiptLinkService } from '@/services/receipt-link-service';
import { createReceiptMatchService } from '@/services/receipt-match-service';
import { createReceiptService } from '@/services/receipt-service';
import { createShoppingService } from '@/services/shopping-service';
import { createTransactionService, type TransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const START = new Date(2026, 11, 28, 12, 0, 0).getTime();

const item = (name: string, totalMinor: number, categoryId: string | null = null): EntryItemInput => ({
  name,
  quantity: null,
  totalMinor,
  categoryId,
  itemKind: null,
  categorySource: categoryId === null ? null : 'user',
});
const RICE = item('Rice', 40_000, 'cat_groceries');
const SOAP = item('Soap', 10_000, 'cat_household');

describe('items typed on an entry (D-271)', () => {
  let db: TestDatabase;
  let service: TransactionService;
  let ledger: LedgerService;
  let tick: number;
  let ids: number;
  const newId = () => `id-${++ids}`;
  const clock = () => new Date(START + 1000 * tick++);

  const entry = (overrides: Partial<ManualEntryInput> = {}): ManualEntryInput => ({
    id: 'e',
    type: 'expense',
    amountMinor: 50_000,
    categoryId: 'cat_food',
    transactionDate: '2026-12-28',
    merchant: 'Agora',
    description: null,
    notes: null,
    ...overrides,
  });
  const detail = async (id = 'e') => {
    const found = await ledger.getTransaction(id);
    if (found === null) throw new Error('missing');
    return found;
  };
  const edit = async (overrides: Partial<ManualEntryInput>) => service.update({ ...entry(), ...overrides, expectedUpdatedAt: (await detail()).updatedAt });
  const parts = async () => Object.fromEntries((await detail()).categoryParts.map((part) => [part.categoryId, part.amountMinor]));
  const names = async () => (await detail()).receipts.flatMap((receipt) => receipt.items.map((line) => line.name));
  const undo = async (result: Awaited<ReturnType<typeof edit>>) => {
    if (result.status !== 'updated') throw new Error('nothing to undo');
    await service.undo(result.undoId);
  };

  beforeEach(async () => {
    db = createTestDatabase();
    tick = 0;
    ids = 0;
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    service = createTransactionService({ db: db.executor, newId, clock });
    ledger = createLedgerService(db.executor, () => new Date(START));
  });
  afterEach(() => db.close());

  it('finds the item behind a typed name, with the picture the user gave it (D-296)', async () => {
    const shopping = createShoppingService({ db: db.executor, newId, clock });
    const match = createReceiptMatchService({ db: db.executor, newId, clock });
    await service.addManual(entry({ items: [item('Radish', 40_000), item('Winter coat', 10_000)] }));
    await match.matchSure(null);
    const radish = [...(await match.lineItems((await detail()).receipts[0]?.id ?? '')).values()].find((found) => found.builtinKey === 'radish');
    await shopping.setIcon(radish?.itemId ?? '', 'carrot');

    // The entry, the form and All items all read the same item.
    const byName = await match.itemsByName(['mula', 'Radish', 'Never bought']);
    expect([...byName.keys()]).toEqual(['mula', 'Radish']);
    expect(byName.get('Radish')).toMatchObject({ itemId: radish?.itemId, icon: 'carrot' });
    expect((await match.lineItems((await detail()).receipts[0]?.id ?? '')).size).toBe(1);
    expect((await shopping.items()).items.find((entryItem) => entryItem.item.builtinKey === 'radish')?.item.icon).toBe('carrot');
  });

  it('All items: the groceries line leaves out what is not groceries, though the list has it (D-235)', async () => {
    const shopping = createShoppingService({ db: db.executor, newId, clock });
    await service.addManual(entry({ categoryId: 'cat_groceries', items: [item('Radish', 50_000)] }));
    await shopping.add('Jacket');
    await service.addManual(entry({ id: 'j', amountMinor: 770_000, categoryId: 'cat_shopping', items: [item('Jacket', 770_000)] }));
    await createReceiptMatchService({ db: db.executor, newId, clock }).matchSure(null);
    const { items, groceries } = await shopping.items();
    expect(items.map((found) => found.spentMinor)).toEqual([770_000, 50_000]);
    expect(groceries).toEqual({ explainedMinor: 50_000, totalMinor: 50_000 });
  });

  it('saves one entry, counted by its items, that is no receipt anywhere', async () => {
    const saved = await service.addManual(entry({ amountMinor: 60_000, items: [RICE, SOAP] }));
    expect(saved).toMatchObject({ status: 'saved', itemListId: expect.any(String) });
    expect(await parts()).toEqual({ cat_groceries: 40_000, cat_household: 10_000, cat_food: 10_000 });
    expect(await detail()).toMatchObject({ amountMinor: 60_000, source: 'manual', receiptId: null, receiptCount: 0, receiptItemCount: 2, receipts: [{ typed: true, merchant: 'Agora', receiptDate: '2026-12-28' }] });
    expect((await summarizeLedger(db.executor)).receiptCount).toBe(0);
    expect((await createExportRepository(db.executor).listTransactions())[0]).toMatchObject({ receiptCount: 0, parts: expect.arrayContaining([expect.objectContaining({ amountMinor: 40_000 })]) });
    // A second tap on Save writes nothing more.
    expect(await service.addManual(entry({ items: [RICE] }))).toEqual({ status: 'already_saved', transactionId: 'e', itemListId: null });
    expect(await names()).toEqual(['Rice', 'Soap']);
  });

  it('shares the amount when the items come to more, as the preview said', async () => {
    const items = [item('A', 30_000, 'cat_groceries'), item('B', 30_000)];
    await service.addManual(entry({ amountMinor: 50_000, items }));
    const preview = categoryPartsOf(50_000, 'cat_food', {
      lines: items.map(({ categoryId, totalMinor }) => ({ categoryId, band: null, totalMinor })),
      taxMinor: null,
      discountMinor: null,
      roundingMinor: null,
      totalMinor: 60_000,
    });
    expect(await parts()).toEqual(Object.fromEntries(preview.map((part) => [part.categoryId, part.amountMinor])));
    expect(await parts()).toEqual({ cat_groceries: 25_000, cat_food: 25_000 });
  });

  it('changes, removes and adds items in an edit, each with undo', async () => {
    await service.addManual(entry({ items: [RICE, SOAP] }));
    const changed = await edit({ items: [RICE, item('Shampoo', 10_000)] });
    expect(await names()).toEqual(['Rice', 'Shampoo']);
    expect(await parts()).toEqual({ cat_groceries: 40_000, cat_food: 10_000 });
    await undo(changed);
    expect(await names()).toEqual(['Rice', 'Soap']);
    expect(await parts()).toEqual({ cat_groceries: 40_000, cat_household: 10_000 });

    const removed = await edit({ items: [] });
    expect(await names()).toEqual([]);
    expect(await parts()).toEqual({});
    await undo(removed);
    expect(await names()).toEqual(['Rice', 'Soap']);
    expect(await edit({ items: [RICE, SOAP] })).toEqual({ status: 'unchanged' });
  });

  it('adds the first items to an entry saved without any', async () => {
    await service.addManual(entry());
    const added = await edit({ items: [RICE] });
    expect(await parts()).toEqual({ cat_groceries: 40_000, cat_food: 10_000 });
    await undo(added);
    expect((await detail()).receipts).toEqual([]);
    expect(await parts()).toEqual({});
  });

  it('keeps the list in step with the entry when an edit does not mention it', async () => {
    await service.addManual(entry({ items: [RICE, item('Tea', 10_000, 'cat_food')] }));
    const result = await edit({ amountMinor: 30_000, transactionDate: '2026-12-20', merchant: 'Shwapno', categoryId: 'cat_household' });
    expect(await detail()).toMatchObject({ amountMinor: 30_000, receipts: [{ receiptDate: '2026-12-20', merchant: 'Shwapno', coveredMinor: 30_000 }] });
    expect(await parts()).toEqual({ cat_groceries: 24_000, cat_household: 6_000 });
    await undo(result);
    expect(await parts()).toEqual({ cat_groceries: 40_000, cat_food: 10_000 });
    expect(await detail()).toMatchObject({ receipts: [{ receiptDate: '2026-12-28', merchant: 'Agora', coveredMinor: 50_000 }] });
  });

  it('drops the items when the entry becomes income, and brings them back with undo', async () => {
    await service.addManual(entry({ items: [RICE] }));
    const result = await edit({ type: 'income', categoryId: 'cat_salary' });
    expect((await detail()).receipts).toEqual([]);
    await undo(result);
    expect(await names()).toEqual(['Rice']);
  });

  it('goes and comes back with a deleted entry', async () => {
    await service.addManual(entry({ items: [RICE] }));
    const { undoId } = await service.delete('e', (await detail()).updatedAt);
    expect(await createEntryItemsService(db.executor).past()).toEqual([]);
    await service.undo(undoId);
    expect(await names()).toEqual(['Rice']);
  });

  it('refuses items on income, with a category that is gone, or beside a receipt', async () => {
    await expect(service.addManual(entry({ type: 'income', categoryId: 'cat_salary', items: [RICE] }))).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(service.addManual(entry({ items: [item('X', 100, 'cat_salary')] }))).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND', fields: ['items'] });
    expect(await ledger.getTransaction('e')).toBeNull();
  });

  describe('and a scanned receipt', () => {
    const attach = async () =>
      createReceiptService({ db: db.executor, newId, clock, keepImages: () => false, imageStore: { persist: async () => [], remove: async () => undefined, discard: async () => undefined } }).attach({
        receiptId: 'r',
        entryId: 'e',
        expectedUpdatedAt: (await detail()).updatedAt,
        merchant: 'Agora',
        receiptDate: '2026-12-28',
        items: [{ id: 'l', name: 'Printed rice', quantity: 1, unitPriceMinor: null, totalMinor: 50_000, categoryId: 'cat_groceries', categoryBand: 'sure' }],
        subtotalMinor: null,
        taxMinor: null,
        discountMinor: null,
        roundingMinor: null,
        totalMinor: 50_000,
        ocrStatus: 'completed',
        rawOcrText: null,
        images: [],
        choice: { amount: 'entry', date: 'entry' },
        useReceiptMerchant: false,
      });

    it('takes the place of the typed items, with undo', async () => {
      await service.addManual(entry({ items: [RICE, SOAP] }));
      const { undoGroupId } = await attach();
      expect(await names()).toEqual(['Printed rice']);
      expect(await parts()).toEqual({ cat_groceries: 50_000 });
      await expect(edit({ items: [SOAP] })).rejects.toMatchObject({ code: 'INVALID_INPUT', fields: ['items'] });
      await createReceiptLinkService({ db: db.executor, newId, clock }).undo(undoGroupId ?? '');
      expect(await names()).toEqual(['Rice', 'Soap']);
      expect(await parts()).toEqual({ cat_groceries: 40_000, cat_household: 10_000 });
    });

    it('cannot be shared out to another entry when it is a typed list', async () => {
      const { itemListId } = await service.addManual(entry({ items: [RICE] }));
      await service.addManual(entry({ id: 'other' }));
      const links = createReceiptLinkService({ db: db.executor, newId, clock });
      await expect(
        links.link({ transactionId: 'other', expectedUpdatedAt: (await detail('other')).updatedAt, receiptId: itemListId, amountMinor: 100 }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  it('counts a known item as bought once, however often the entry is edited', async () => {
    const match = createReceiptMatchService({ db: db.executor, newId, clock });
    const first = await service.addManual(entry({ items: [item('Eggs', 15_000)] }));
    await match.matchSure(first.itemListId);
    const second = await edit({ items: [item('Eggs', 16_000)] });
    await match.matchSure(second.status === 'updated' ? second.itemListId : null);
    const shown = await db.executor.getAll(
      'SELECT p.paid_minor FROM item_purchases p JOIN receipt_items i ON i.id = p.receipt_item_id JOIN receipts r ON r.id = i.receipt_id WHERE r.deleted_at IS NULL',
    );
    expect(shown).toEqual([{ paid_minor: 16_000 }]);
  });

  it('offers what was bought before', async () => {
    await service.addManual(entry({ items: [RICE] }));
    expect(await createEntryItemsService(db.executor).past()).toMatchObject([{ name: 'Rice', totalMinor: 40_000, categoryId: 'cat_groceries', days: ['2026-12-28'] }]);
  });

  it('offers earlier payees and descriptions of the same type, newest first, without deleted entries (D-275)', async () => {
    const texts = createEntryTextService(db.executor);
    await service.addManual(entry({ description: 'Weekly bazaar' }));
    await service.addManual(entry({ id: 'later', merchant: 'Uber', transactionDate: '2026-12-29', categoryId: 'cat_transportation' }));
    await service.addManual(entry({ id: 'blank', merchant: null }));
    await service.addManual(entry({ id: 'pay', type: 'income', merchant: 'Office', categoryId: 'cat_salary' }));
    await service.addManual(entry({ id: 'gone', merchant: 'Mistake' }));
    await db.executor.run("UPDATE transactions SET deleted_at = 'x' WHERE id = 'gone'");
    expect((await texts.past('expense')).map(({ merchant, description, categoryId, date }) => [merchant, description, categoryId, date])).toEqual([
      ['Uber', null, 'cat_transportation', '2026-12-29'],
      ['Agora', 'Weekly bazaar', 'cat_food', '2026-12-28'],
    ]);
    expect((await texts.past('income')).map(({ merchant }) => merchant)).toEqual(['Office']);
  });

  it('files an item where it was filed before, also under another name of it (D-277)', async () => {
    const guess = async (name: string) =>
      (await createLineCategoryService({ db: db.executor, newId, clock }).prepare()).detect([{ id: 'x', name, totalMinor: null }], { shopType: null, fallbackCategoryId: 'cat_other' }).get('x');
    const shopping = createShoppingService({ db: db.executor, newId, clock });
    await service.addManual(entry({ items: [item('Zorba', 40_000, 'cat_education')] }));
    expect(await guess('zorba')).toMatchObject({ categoryId: 'cat_education', band: 'sure' });
    expect(await guess('Kwix')).toMatchObject({ source: 'fallback' });

    const added = await shopping.add('Zorba');
    if (added.status !== 'added') throw new Error('not added');
    await shopping.saveName(added.item.id, 'Kwix', null);
    expect(await guess('Kwix')).toMatchObject({ categoryId: 'cat_education', source: 'memory' });
    // Both names are one offer now.
    await service.addManual(entry({ id: 'f', transactionDate: '2026-12-29', items: [item('Kwix', 30_000)] }));
    expect(await createEntryItemsService(db.executor).past()).toMatchObject([{ name: 'Kwix', categoryId: 'cat_education', days: ['2026-12-29', '2026-12-28'] }]);
  });
});
