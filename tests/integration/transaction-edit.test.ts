import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import type { ManualEntryInput } from '@/domain/transaction/manual-entry';
import type { TransactionEditInput } from '@/domain/transaction/transaction-edit';
import { NO_FILTER } from '@/domain/transaction/transaction-query';
import { createLedgerService, type LedgerService } from '@/services/ledger-service';
import { createReceiptLinkService } from '@/services/receipt-link-service';
import { createReceiptMatchService } from '@/services/receipt-match-service';
import { createReceiptService, type ReceiptImageStore } from '@/services/receipt-service';
import { createTransactionService, TransactionSaveError, UndoError, type TransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const START = new Date(2026, 11, 8, 12, 0, 0).getTime();

function entry(overrides: Partial<ManualEntryInput> = {}): ManualEntryInput {
  return {
    id: 'tx-1',
    type: 'expense',
    amountMinor: 25000,
    categoryId: 'cat_food',
    transactionDate: '2026-12-08',
    merchant: 'Karim Tea Stall',
    description: 'Tea and snacks',
    notes: null,
    ...overrides,
  };
}

const noImages: ReceiptImageStore = {
  persist: async (_id, uris) => uris.map((_, index) => `receipts/r/part-${index + 1}.jpg`),
  remove: async () => undefined,
  discard: async () => undefined,
};

describe('transaction service: edit, delete and undo', () => {
  let db: TestDatabase;
  let service: TransactionService;
  let ledger: LedgerService;
  let ids: number;
  let tick: number;

  /** Every call is one second later, so each write gets its own `updated_at`. */
  const clock = () => new Date(START + 1000 * tick++);

  const row = (id = 'tx-1') => db.executor.getFirst<Record<string, unknown>>('SELECT * FROM transactions WHERE id = ?', [id]);
  const logs = () =>
    db.executor.getAll<{ id: string; action_type: string; undone_at: string | null }>(
      'SELECT id, action_type, undone_at FROM action_logs ORDER BY rowid',
    );
  const version = async (id = 'tx-1') => {
    const detail = await ledger.getTransaction(id);
    if (detail === null) throw new Error('missing');
    return detail.updatedAt;
  };
  const edit = async (overrides: Partial<TransactionEditInput> = {}): Promise<TransactionEditInput> => ({
    ...entry(),
    expectedUpdatedAt: await version(overrides.id),
    ...overrides,
  });

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    tick = 0;
    await initializeSchema(db.executor, clock);
    ids = 0;
    service = createTransactionService({ db: db.executor, newId: () => `log-${++ids}`, clock });
    ledger = createLedgerService(db.executor, () => new Date(START));
    await service.addManual(entry());
  });

  afterEach(() => db.close());

  describe('detail', () => {
    it('returns every field of a live entry, and null for a missing or deleted one', async () => {
      await expect(ledger.getTransaction('tx-1')).resolves.toMatchObject({
        id: 'tx-1',
        type: 'expense',
        amountMinor: 25000,
        categoryId: 'cat_food',
        categoryIsDefault: true,
        merchant: 'Karim Tea Stall',
        description: 'Tea and snacks',
        notes: null,
        source: 'manual',
        receipts: [],
      });
      await expect(ledger.getTransaction('nope')).resolves.toBeNull();
      await service.delete('tx-1', await version());
      await expect(ledger.getTransaction('tx-1')).resolves.toBeNull();
    });
  });

  describe('update', () => {
    it('writes the change, the new merchant key and an update log holding both states', async () => {
      const before = await version();
      const result = await service.update(
        await edit({ type: 'income', amountMinor: 5_000_000, categoryId: 'cat_salary', merchant: '  Rahim  Traders ', notes: ' paid late ' }),
      );
      expect(result).toEqual({ status: 'updated', undoId: 'log-2' });

      expect(await row()).toMatchObject({
        type: 'income',
        amount_minor: 5_000_000,
        category_id: 'cat_salary',
        merchant: 'Rahim  Traders',
        merchant_key: toMerchantKey('Rahim Traders'),
        notes: 'paid late',
        deleted_at: null,
      });
      expect(await version()).not.toBe(before);

      const log = await db.executor.getFirst<{ action_type: string; previous_data: string; new_data: string }>(
        "SELECT action_type, previous_data, new_data FROM action_logs WHERE id = 'log-2'",
      );
      expect(log?.action_type).toBe('update');
      expect(JSON.parse(log?.previous_data ?? '{}')).toMatchObject({ amountMinor: 25000, type: 'expense', updatedAt: before });
      expect(JSON.parse(log?.new_data ?? '{}')).toMatchObject({ amountMinor: 5_000_000, type: 'income' });
    });

    it('writes nothing when nothing changed', async () => {
      const before = await version();
      await expect(service.update(await edit({ merchant: 'Karim Tea Stall' }))).resolves.toEqual({ status: 'unchanged' });
      expect(await version()).toBe(before);
      expect((await logs()).map((log) => log.action_type)).toEqual(['create']);
    });

    it('refuses an edit made from an older version, and one of a deleted entry', async () => {
      const stale = await edit({ amountMinor: 30000 });
      await service.update(await edit({ amountMinor: 26000 }));
      await expect(service.update(stale)).rejects.toMatchObject({ code: 'CHANGED_ELSEWHERE' });

      await service.delete('tx-1', await version());
      const error = await service.update({ ...stale, expectedUpdatedAt: 'x' }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(TransactionSaveError);
      expect(error).toMatchObject({ code: 'NOT_FOUND' });
      expect(await row()).toMatchObject({ amount_minor: 26000 });
    });

    it('names invalid fields and refuses a category of the other type', async () => {
      await expect(service.update({ ...(await edit()), amountMinor: 0, transactionDate: '2026-02-30' })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        fields: expect.arrayContaining(['amountMinor', 'transactionDate']),
      });
      await expect(service.update({ ...(await edit()), source: 'receipt' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      await expect(service.update(await edit({ type: 'income' }))).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
      await expect(service.update(await edit({ categoryId: 'cat_missing' }))).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
      expect(await row()).toMatchObject({ type: 'expense', amount_minor: 25000, category_id: 'cat_food' });
    });

    it('keeps a category that was deleted after it was chosen, but does not let a new entry pick it', async () => {
      await db.executor.run("UPDATE categories SET deleted_at = 'x' WHERE id = 'cat_food'");
      await expect(service.update(await edit({ notes: 'still food' }))).resolves.toMatchObject({ status: 'updated' });
      await expect(service.update(await edit({ type: 'income', categoryId: 'cat_food' }))).rejects.toMatchObject({
        code: 'CATEGORY_NOT_FOUND',
      });
    });

    it('keeps the largest amount exactly', async () => {
      await service.update(await edit({ amountMinor: MAX_AMOUNT_MINOR }));
      expect(await row()).toMatchObject({ amount_minor: MAX_AMOUNT_MINOR });
    });
  });

  describe('delete', () => {
    it('soft-deletes the entry, leaves it out of the list and totals, and logs it', async () => {
      await service.addManual(entry({ id: 'tx-2', amountMinor: 1000 }));
      const { undoId } = await service.delete('tx-1', await version());

      expect(await row()).toMatchObject({ id: 'tx-1', amount_minor: 25000 });
      expect((await row())?.deleted_at).toEqual(expect.any(String));
      const page = await ledger.listTransactions(NO_FILTER, null);
      expect(page.items.map((item) => item.id)).toEqual(['tx-2']);
      await expect(ledger.summarizeTransactions(NO_FILTER)).resolves.toEqual({ count: 1, expenseMinor: 1000, incomeMinor: 0 });
      expect((await logs()).find((log) => log.id === undoId)?.action_type).toBe('delete');
    });

    it('refuses to delete twice, or from an older version', async () => {
      const stale = await version();
      await service.update(await edit({ amountMinor: 26000 }));
      await expect(service.delete('tx-1', stale)).rejects.toMatchObject({ code: 'CHANGED_ELSEWHERE' });
      await service.delete('tx-1', await version());
      await expect(service.delete('tx-1', 'any')).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(service.delete('missing', 'any')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('undo', () => {
    it('brings back a deleted entry with every field unchanged', async () => {
      const original = await ledger.getTransaction('tx-1');
      const { undoId } = await service.delete('tx-1', await version());

      await expect(service.undo(undoId)).resolves.toEqual({ transactionId: 'tx-1', undone: 'delete' });
      const restored = await ledger.getTransaction('tx-1');
      expect({ ...restored, updatedAt: '' }).toEqual({ ...original, updatedAt: '' });
      expect((await logs()).map((log) => [log.action_type, log.undone_at !== null])).toEqual([
        ['create', false],
        ['delete', true],
        ['restore', false],
      ]);
    });

    it('puts back the state before an edit, merchant key included', async () => {
      const { status, ...rest } = await service.update(await edit({ amountMinor: 99900, merchant: 'Other Shop', notes: 'x' }));
      expect(status).toBe('updated');
      const undoId = 'undoId' in rest ? rest.undoId : '';

      await expect(service.undo(undoId)).resolves.toEqual({ transactionId: 'tx-1', undone: 'update' });
      expect(await row()).toMatchObject({
        amount_minor: 25000,
        merchant: 'Karim Tea Stall',
        merchant_key: 'karim tea stall',
        notes: null,
        deleted_at: null,
      });
    });

    it('undoes only once', async () => {
      const { undoId } = await service.delete('tx-1', await version());
      await service.undo(undoId);
      const error = await service.undo(undoId).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(UndoError);
      expect(error).toMatchObject({ code: 'ALREADY_UNDONE' });
    });

    it('refuses to undo an action that a later change followed, and changes nothing', async () => {
      const first = await service.update(await edit({ amountMinor: 30000 }));
      await service.update(await edit({ amountMinor: 40000 }));
      const undoId = first.status === 'updated' ? first.undoId : '';
      await expect(service.undo(undoId)).rejects.toMatchObject({ code: 'NOT_LATEST' });
      expect(await row()).toMatchObject({ amount_minor: 40000 });
    });

    it('refuses ids that are not a transaction edit or delete', async () => {
      await expect(service.undo('log-1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(service.undo('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('refuses an unreadable log entry and a row that no longer matches it', async () => {
      const { undoId } = await service.delete('tx-1', await version());
      await db.executor.run("UPDATE action_logs SET previous_data = '{not json' WHERE id = ?", [undoId]);
      await expect(service.undo(undoId)).rejects.toMatchObject({ code: 'CANNOT_UNDO' });

      await service.addManual(entry({ id: 'tx-2' }));
      const second = await service.delete('tx-2', await version('tx-2'));
      await db.executor.run("UPDATE transactions SET deleted_at = NULL WHERE id = 'tx-2'");
      await expect(service.undo(second.undoId)).rejects.toMatchObject({ code: 'CANNOT_UNDO' });
      expect((await logs()).filter((log) => log.undone_at !== null)).toEqual([]);
    });

    it('rolls back everything when the restore log cannot be written', async () => {
      const { undoId } = await service.delete('tx-1', await version());
      const broken = createTransactionService({ db: db.executor, newId: () => 'log-1', clock });
      await expect(broken.undo(undoId)).rejects.toThrow(/UNIQUE|PRIMARY KEY/);
      expect((await row())?.deleted_at).toEqual(expect.any(String));
      expect((await logs()).find((log) => log.id === undoId)?.undone_at).toBeNull();
    });
  });

  describe('receipt entries', () => {
    const receiptInput = {
      receiptId: 'r-1',
      transactionId: 't-r',
      merchant: 'Freshmart',
      receiptDate: '2026-12-05',
      categoryId: 'cat_groceries',
      items: [
        { id: 'i-1', name: 'Rice 5kg', quantity: 1, unitPriceMinor: 42000, totalMinor: 42000 },
        { id: 'i-2', name: 'Onion', quantity: 1.25, unitPriceMinor: 6000, totalMinor: 7500 },
      ],
      subtotalMinor: 49500,
      taxMinor: null,
      discountMinor: null,
      roundingMinor: null,
      totalMinor: 49500,
      ocrStatus: 'completed',
      rawOcrText: null,
      images: [],
    } as const;

    beforeEach(async () => {
      const receipts = createReceiptService({ db: db.executor, imageStore: noImages, newId: () => `rlog-${++ids}`, keepImages: () => true, clock });
      await receipts.save(receiptInput);
    });

    const receiptEdit = async (overrides: Partial<TransactionEditInput> = {}): Promise<TransactionEditInput> => ({
      id: 't-r',
      type: 'expense',
      amountMinor: 49500,
      categoryId: 'cat_groceries',
      transactionDate: '2026-12-05',
      merchant: 'Freshmart',
      description: null,
      notes: null,
      expectedUpdatedAt: await version('t-r'),
      ...overrides,
    });

    it('shows the receipt lines in printed order with its figures', async () => {
      const detail = await ledger.getTransaction('t-r');
      expect(detail?.receipts).toHaveLength(1);
      expect(detail?.receipts[0]).toMatchObject({
        id: 'r-1',
        merchant: 'Freshmart',
        receiptDate: '2026-12-05',
        linkAmountMinor: null,
        coveredMinor: 49500,
        sharedWith: 0,
        origin: true,
        deletedAt: null,
        subtotalMinor: 49500,
        taxMinor: null,
        discountMinor: null,
        roundingMinor: null,
        totalMinor: 49500,
        partCount: 0,
        items: [
          { name: 'Rice 5kg', quantity: 1, unitPriceMinor: 42000, totalMinor: 42000, categoryId: null, sourcePart: null, sourceBox: null },
          { name: 'Onion', quantity: 1.25, unitPriceMinor: 6000, totalMinor: 7500, categoryId: null, sourcePart: null, sourceBox: null },
        ],
        photos: [],
      });
      expect(detail?.receiptItemCount).toBe(2);
      expect(detail?.receiptCount).toBe(1);
    });

    it('lets category, merchant, description and notes change, but never the total or type', async () => {
      await expect(service.update(await receiptEdit({ categoryId: 'cat_food', notes: 'weekly shop' }))).resolves.toMatchObject({
        status: 'updated',
      });
      for (const locked of [{ amountMinor: 49000 }, { type: 'income' as const, categoryId: 'cat_salary' }]) {
        await expect(service.update(await receiptEdit({ categoryId: 'cat_food', ...locked }))).rejects.toMatchObject({
          code: 'LOCKED_FIELD',
        });
      }
      expect(await row('t-r')).toMatchObject({ amount_minor: 49500, transaction_date: '2026-12-05', category_id: 'cat_food' });
      const receipt = await db.executor.getFirst<{ total_minor: number }>("SELECT total_minor FROM receipts WHERE id = 'r-1'");
      expect(receipt?.total_minor).toBe(49500);
    });

    describe('correcting the date (D-269)', () => {
      const receiptDate = async () =>
        (await db.executor.getFirst<{ receipt_date: string }>("SELECT receipt_date FROM receipts WHERE id = 'r-1'"))?.receipt_date;
      const purchases = () => db.executor.getAll<{ bought_on: string }>('SELECT bought_on FROM item_purchases ORDER BY rowid');

      it('moves the entry, its receipt and the item purchases together, and undo puts all back', async () => {
        await createReceiptMatchService({ db: db.executor, newId: () => `match-${++ids}`, clock }).matchSure('r-1');
        const before = await purchases();
        expect(before.length).toBeGreaterThan(0);
        expect(new Set(before.map((purchase) => purchase.bought_on))).toEqual(new Set(['2026-12-05']));

        const result = await service.update(await receiptEdit({ transactionDate: '2026-11-28' }));
        if (result.status !== 'updated') throw new Error('not updated');
        expect(await row('t-r')).toMatchObject({ transaction_date: '2026-11-28', amount_minor: 49500, source: 'receipt', receipt_id: 'r-1' });
        expect(await receiptDate()).toBe('2026-11-28');
        expect(new Set((await purchases()).map((purchase) => purchase.bought_on))).toEqual(new Set(['2026-11-28']));
        expect((await ledger.getTransaction('t-r'))?.receipts[0]?.items).toHaveLength(2);

        await service.undo(result.undoId);
        expect(await row('t-r')).toMatchObject({ transaction_date: '2026-12-05' });
        expect(await receiptDate()).toBe('2026-12-05');
        expect(await purchases()).toEqual(before);
      });

      it('leaves the receipt alone when its own date already differed, also on undo', async () => {
        await db.executor.run("UPDATE receipts SET receipt_date = '2026-11-28' WHERE id = 'r-1'");
        const result = await service.update(await receiptEdit({ transactionDate: '2026-11-28' }));
        if (result.status !== 'updated') throw new Error('not updated');
        await service.undo(result.undoId);
        expect(await receiptDate()).toBe('2026-11-28');
      });

      it('changes only the edited entry when the receipt was split', async () => {
        const links = createReceiptLinkService({ db: db.executor, newId: () => `split-${++ids}`, clock });
        await links.split({
          receiptId: 'r-1',
          entryId: 't-r',
          expectedUpdatedAt: await version('t-r'),
          parts: [
            { categoryId: 'cat_groceries', amountMinor: 42000, existingEntryId: null },
            { categoryId: 'cat_food', amountMinor: 7500, existingEntryId: null },
          ],
        });
        await service.update(await receiptEdit({ amountMinor: 42000, transactionDate: '2026-11-28' }));
        const dates = await db.executor.getAll<{ transaction_date: string }>("SELECT transaction_date FROM transactions WHERE receipt_id = 'r-1' ORDER BY rowid");
        expect(dates.map((entry) => entry.transaction_date)).toEqual(['2026-11-28', '2026-12-05']);
        expect(await receiptDate()).toBe('2026-12-05');
      });
    });

    it('deletes and restores the receipt together with its expense', async () => {
      const receiptDeleted = async () =>
        (await db.executor.getFirst<{ deleted_at: string | null }>("SELECT deleted_at FROM receipts WHERE id = 'r-1'"))?.deleted_at;
      const { undoId } = await service.delete('t-r', await version('t-r'));
      expect(await receiptDeleted()).toEqual(expect.any(String));
      expect(await db.executor.getFirst<{ n: number }>('SELECT count(*) AS n FROM receipt_items')).toEqual({ n: 2 });

      await service.undo(undoId);
      expect(await receiptDeleted()).toBeNull();
      expect((await ledger.getTransaction('t-r'))?.receipts[0]?.items).toHaveLength(2);
    });
  });
});
