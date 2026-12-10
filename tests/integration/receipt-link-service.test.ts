import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { AttachReceiptInput, SaveReceiptInput } from '@/domain/receipt/receipt-input';
import { ALL_TRANSACTIONS } from '@/domain/transaction/transaction-query';
import { createLedgerService } from '@/services/ledger-service';
import { createReceiptLinkService, ReceiptLinkError, type ReceiptLinkService } from '@/services/receipt-link-service';
import { createReceiptService, type ReceiptImageStore, type ReceiptService } from '@/services/receipt-service';
import { createTransactionService, TransactionSaveError, type TransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const noImages: ReceiptImageStore = {
  persist: async (_id, uris) => uris.map((_, index) => `receipts/x/part-${index + 1}.jpg`),
  remove: async () => undefined,
  discard: async () => undefined,
};

function scan(overrides: Partial<SaveReceiptInput> = {}): SaveReceiptInput {
  return {
    receiptId: 'r-1',
    transactionId: 't-scan',
    merchant: 'Agora',
    receiptDate: '2026-12-08',
    categoryId: 'cat_groceries',
    items: [
      { id: 'i-1', name: 'Rice 5kg', quantity: 1, unitPriceMinor: 42000, totalMinor: 42000, sourcePart: 1, sourceBox: { left: 0.05, top: 0.3, right: 0.95, bottom: 0.34 } },
      { id: 'i-2', name: 'Soap', quantity: 2, unitPriceMinor: 4000, totalMinor: 8000, sourcePart: 2, sourceBox: null },
    ],
    subtotalMinor: 50000,
    taxMinor: null,
    discountMinor: null,
    roundingMinor: null,
    totalMinor: 50000,
    ocrStatus: 'completed',
    rawOcrText: null,
    images: [],
    ...overrides,
  };
}

function attachInput(overrides: Partial<AttachReceiptInput> = {}): Omit<AttachReceiptInput, 'expectedUpdatedAt'> & { expectedUpdatedAt?: string } {
  const { transactionId: _t, categoryId: _c, ...fields } = scan({ receiptId: 'r-a' });
  return { ...fields, entryId: 't-cash', choice: { amount: 'receipts', date: 'receipt' }, useReceiptMerchant: false, ...overrides };
}

describe('receipts and entries (D-91 to D-99)', () => {
  let db: TestDatabase;
  let ids: number;
  let tick: number;
  let links: ReceiptLinkService;
  let receipts: ReceiptService;
  let transactions: TransactionService;

  const clock = () => new Date(Date.UTC(2026, 11, 10, 6, 0, tick++));
  const version = async (id: string) =>
    (await db.executor.getFirst<{ updated_at: string }>('SELECT updated_at FROM transactions WHERE id = ?', [id]))?.updated_at ?? '';
  const entry = async (id: string) =>
    db.executor.getFirst<{ amount_minor: number; transaction_date: string; merchant: string | null; category_id: string; source: string; deleted_at: string | null }>(
      'SELECT amount_minor, transaction_date, merchant, category_id, source, deleted_at FROM transactions WHERE id = ?',
      [id],
    );
  const liveLinks = async () =>
    db.executor.getAll<{ transaction_id: string; receipt_id: string; amount_minor: number | null }>(
      'SELECT transaction_id, receipt_id, amount_minor FROM transaction_receipts WHERE deleted_at IS NULL ORDER BY transaction_id, receipt_id',
    );
  const receiptDeleted = async (id: string) => {
    const row = await db.executor.getFirst<{ deleted_at: string | null }>('SELECT deleted_at FROM receipts WHERE id = ?', [id]);
    return row === null ? 'missing' : row.deleted_at;
  };
  const totals = async () => createTransactionRepository(db.executor).summarize(ALL_TRANSACTIONS);
  const addCash = async (id: string, amountMinor: number, date = '2026-12-07', merchant: string | null = null, type: 'expense' | 'income' = 'expense') =>
    transactions.addManual({
      id,
      type,
      amountMinor,
      categoryId: type === 'income' ? 'cat_salary' : 'cat_food',
      merchant,
      description: null,
      notes: null,
      transactionDate: date,
    });

  beforeEach(async () => {
    db = createTestDatabase();
    tick = 0;
    ids = 0;
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    const newId = () => `id-${++ids}`;
    links = createReceiptLinkService({ db: db.executor, newId, clock });
    receipts = createReceiptService({ db: db.executor, imageStore: noImages, newId, keepImages: () => true, clock });
    transactions = createTransactionService({ db: db.executor, newId, clock });
  });

  afterEach(() => db.close());

  describe('attach a new scan to an entry already logged', () => {
    it('saves the receipt onto the entry, applies "Which is right?", keeps the category, and undoes as one', async () => {
      await addCash('t-cash', 45000);
      const before = await totals();
      const result = await receipts.attach({ ...attachInput(), expectedUpdatedAt: await version('t-cash') });
      expect(result).toMatchObject({ status: 'attached', receiptId: 'r-a', transactionId: 't-cash' });
      expect(await entry('t-cash')).toMatchObject({ amount_minor: 50000, transaction_date: '2026-12-08', merchant: 'Agora', category_id: 'cat_food', source: 'manual' });
      expect(await liveLinks()).toEqual([{ transaction_id: 't-cash', receipt_id: 'r-a', amount_minor: null }]);
      expect((await totals()).count).toBe(before.count);
      expect(await db.executor.getAll('SELECT source_part, source_box FROM receipt_items ORDER BY line_no')).toEqual([
        { source_part: 1, source_box: '{"left":0.05,"top":0.3,"right":0.95,"bottom":0.34}' },
        { source_part: 2, source_box: null },
      ]);

      const detail = await createLedgerService(db.executor, clock).getTransaction('t-cash');
      expect(detail?.receiptCount).toBe(1);
      expect(detail?.receipts[0]).toMatchObject({ id: 'r-a', origin: false, coveredMinor: 50000 });
      expect(detail?.receipts[0]?.items[0]?.sourceBox).toEqual({ left: 0.05, top: 0.3, right: 0.95, bottom: 0.34 });

      // A retry with the same receipt id writes nothing again.
      await expect(receipts.attach({ ...attachInput(), expectedUpdatedAt: 'stale' })).resolves.toMatchObject({ status: 'already_saved' });

      if (result.undoGroupId === null) throw new Error('expected a group');
      await links.undo(result.undoGroupId);
      expect(await entry('t-cash')).toMatchObject({ amount_minor: 45000, transaction_date: '2026-12-07', merchant: null });
      expect(await liveLinks()).toEqual([]);
      expect(await receiptDeleted('r-a')).toEqual(expect.any(String));
      await expect(links.undo(result.undoGroupId)).rejects.toMatchObject({ code: 'CANNOT_UNDO' });
    });

    it('keeps the entry as it is when the user says the entry is right, and a typed shop name unless asked', async () => {
      await addCash('t-cash', 45000, '2026-12-07', 'Corner shop');
      await receipts.attach({ ...attachInput({ choice: { amount: 'entry', date: 'entry' } }), expectedUpdatedAt: await version('t-cash') });
      expect(await entry('t-cash')).toMatchObject({ amount_minor: 45000, transaction_date: '2026-12-07', merchant: 'Corner shop' });
      await addCash('t-2', 50000, '2026-12-08', 'Corner shop');
      await receipts.attach({ ...attachInput({ receiptId: 'r-b', entryId: 't-2', useReceiptMerchant: true, items: [] }), expectedUpdatedAt: await version('t-2') });
      expect(await entry('t-2')).toMatchObject({ merchant: 'Agora' });
    });

    it('refuses income, a changed entry and a deleted entry, leaving nothing behind', async () => {
      await addCash('t-cash', 45000);
      await addCash('t-pay', 45000, '2026-12-07', null, 'income');
      await expect(receipts.attach({ ...attachInput({ entryId: 't-pay' }), expectedUpdatedAt: await version('t-pay') })).rejects.toMatchObject({
        code: 'CANNOT_TAKE_RECEIPT',
      });
      await expect(receipts.attach({ ...attachInput(), expectedUpdatedAt: 'older' })).rejects.toBeInstanceOf(ReceiptLinkError);
      await transactions.delete('t-cash', await version('t-cash'));
      await expect(receipts.attach({ ...attachInput(), expectedUpdatedAt: await version('t-cash') })).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(await db.executor.getFirst('SELECT count(*) AS n FROM receipts')).toEqual({ n: 0 });
    });
  });

  describe('link, unlink and delete', () => {
    beforeEach(async () => {
      await receipts.save(scan());
      await addCash('t-cash', 8000, '2026-12-08');
    });

    it('shares a receipt: the whole link keeps what the new one leaves, never over the total', async () => {
      await expect(
        links.link({ transactionId: 't-cash', expectedUpdatedAt: await version('t-cash'), receiptId: 'r-1', amountMinor: 50000 }),
      ).rejects.toMatchObject({ code: 'OVER_TOTAL' });
      await expect(
        links.link({ transactionId: 't-cash', expectedUpdatedAt: await version('t-cash'), receiptId: 'r-1', amountMinor: null }),
      ).rejects.toMatchObject({ code: 'OVER_TOTAL' });
      const before = await totals();
      const { undoGroupId } = await links.link({ transactionId: 't-cash', expectedUpdatedAt: await version('t-cash'), receiptId: 'r-1', amountMinor: 8000 });
      expect(await liveLinks()).toEqual([
        { transaction_id: 't-cash', receipt_id: 'r-1', amount_minor: 8000 },
        { transaction_id: 't-scan', receipt_id: 'r-1', amount_minor: 42000 },
      ]);
      expect(await totals()).toEqual(before);
      await expect(
        links.link({ transactionId: 't-cash', expectedUpdatedAt: await version('t-cash'), receiptId: 'r-1', amountMinor: 1 }),
      ).rejects.toMatchObject({ code: 'ALREADY_LINKED' });
      expect((await links.listHolders('r-1')).map((holder) => [holder.transactionId, holder.amountMinor, holder.origin])).toEqual([
        ['t-scan', 42000, true],
        ['t-cash', 8000, false],
      ]);
      expect((await links.listForEntry('t-scan'))[0]).toMatchObject({ sharedWith: 1, coveredMinor: 42000 });

      await links.undo(undoGroupId);
      expect(await liveLinks()).toEqual([{ transaction_id: 't-scan', receipt_id: 'r-1', amount_minor: null }]);
    });

    it('deletes a receipt only with its last link, and brings it back on undo', async () => {
      await links.link({ transactionId: 't-cash', expectedUpdatedAt: await version('t-cash'), receiptId: 'r-1', amountMinor: 8000 });
      const { undoId } = await transactions.delete('t-scan', await version('t-scan'));
      expect(await receiptDeleted('r-1')).toBeNull();
      expect(await liveLinks()).toEqual([{ transaction_id: 't-cash', receipt_id: 'r-1', amount_minor: 8000 }]);
      await transactions.undo(undoId);
      expect(await liveLinks()).toHaveLength(2);

      const [own] = await links.listForEntry('t-cash');
      if (own === undefined) throw new Error('expected a link');
      const link = await db.executor.getFirst<{ updated_at: string }>('SELECT updated_at FROM transaction_receipts WHERE id = ?', [own.linkId]);
      await expect(links.unlink(own.linkId, 'older')).rejects.toMatchObject({ code: 'CHANGED_ELSEWHERE' });
      await links.unlink(own.linkId, link?.updated_at ?? '');
      expect(await receiptDeleted('r-1')).toBeNull();

      const { undoId: lastDelete } = await transactions.delete('t-scan', await version('t-scan'));
      expect(await receiptDeleted('r-1')).toEqual(expect.any(String));
      await transactions.undo(lastDelete);
      expect(await receiptDeleted('r-1')).toBeNull();
      expect(await liveLinks()).toEqual([{ transaction_id: 't-scan', receipt_id: 'r-1', amount_minor: 42000 }]);
    });

    it('unlinking the last link deletes the receipt; undo restores both', async () => {
      const [own] = await links.listForEntry('t-scan');
      if (own === undefined) throw new Error('expected a link');
      const link = await db.executor.getFirst<{ updated_at: string }>('SELECT updated_at FROM transaction_receipts WHERE id = ?', [own.linkId]);
      const { undoGroupId } = await links.unlink(own.linkId, link?.updated_at ?? '');
      expect(await receiptDeleted('r-1')).toEqual(expect.any(String));
      expect(await entry('t-scan')).toMatchObject({ deleted_at: null, amount_minor: 50000 });
      await links.undo(undoGroupId);
      expect(await receiptDeleted('r-1')).toBeNull();
      expect(await liveLinks()).toHaveLength(1);
    });

    it('asks before an edit lowers an amount below its receipts, then lowers the links with it (D-98)', async () => {
      await links.link({ transactionId: 't-cash', expectedUpdatedAt: await version('t-cash'), receiptId: 'r-1', amountMinor: 8000 });
      const edit = async () => ({
        id: 't-cash',
        type: 'expense' as const,
        amountMinor: 5000,
        categoryId: 'cat_food',
        merchant: null,
        description: null,
        notes: null,
        transactionDate: '2026-12-08',
        expectedUpdatedAt: await version('t-cash'),
      });
      await expect(transactions.update(await edit())).rejects.toBeInstanceOf(TransactionSaveError);
      await expect(transactions.update(await edit())).rejects.toMatchObject({ code: 'BELOW_RECEIPTS' });
      const result = await transactions.update(await edit(), { lowerReceiptLinks: true });
      expect((await liveLinks()).find((row) => row.transaction_id === 't-cash')?.amount_minor).toBe(5000);
      if (result.status !== 'updated') throw new Error('expected an update');
      await transactions.undo(result.undoId);
      expect(await entry('t-cash')).toMatchObject({ amount_minor: 8000 });
      expect((await liveLinks()).find((row) => row.transaction_id === 't-cash')?.amount_minor).toBe(8000);
    });
  });

  describe('split by category (D-96)', () => {
    beforeEach(async () => {
      await receipts.save(scan());
    });

    it('turns one receipt entry into parts that add up to the total, and undoes as one', async () => {
      const before = await totals();
      await addCash('t-other', 8000, '2026-12-08');
      const result = await links.split({
        receiptId: 'r-1',
        entryId: 't-scan',
        expectedUpdatedAt: await version('t-scan'),
        parts: [
          { categoryId: 'cat_groceries', amountMinor: 30000, existingEntryId: null },
          { categoryId: 'cat_shopping', amountMinor: 12000, existingEntryId: null },
          { categoryId: 'cat_food', amountMinor: 8000, existingEntryId: 't-other' },
        ],
      });
      expect(result.entryIds[0]).toBe('t-scan');
      expect(result.entryIds[2]).toBe('t-other');
      const created = result.entryIds[1] ?? '';
      expect(await entry('t-scan')).toMatchObject({ amount_minor: 30000, category_id: 'cat_groceries' });
      expect(await entry(created)).toMatchObject({ amount_minor: 12000, category_id: 'cat_shopping', source: 'receipt', merchant: 'Agora', transaction_date: '2026-12-08' });
      const sum = (await liveLinks()).reduce((total, row) => total + (row.amount_minor ?? 0), 0);
      expect(sum).toBe(50000);
      // The spending total is still the receipt's (50,000) plus the cash entry.
      expect((await totals()).expenseMinor).toBe(before.expenseMinor + 8000 - 8000);

      await links.undo(result.undoGroupId);
      expect(await entry('t-scan')).toMatchObject({ amount_minor: 50000, category_id: 'cat_groceries' });
      expect(await entry(created)).toMatchObject({ deleted_at: expect.any(String) });
      expect(await liveLinks()).toEqual([{ transaction_id: 't-scan', receipt_id: 'r-1', amount_minor: null }]);
    });

    it('refuses parts that do not add up, a changed entry, and a shared receipt', async () => {
      const parts = [
        { categoryId: 'cat_groceries', amountMinor: 30000, existingEntryId: null },
        { categoryId: 'cat_shopping', amountMinor: 12000, existingEntryId: null },
      ];
      await expect(links.split({ receiptId: 'r-1', entryId: 't-scan', expectedUpdatedAt: await version('t-scan'), parts })).rejects.toMatchObject({
        code: 'SPLIT_INVALID',
      });
      await expect(
        links.split({ receiptId: 'r-1', entryId: 't-scan', expectedUpdatedAt: 'older', parts: [parts[0], { ...parts[1], amountMinor: 20000 }] }),
      ).rejects.toMatchObject({ code: 'CHANGED_ELSEWHERE' });
      await addCash('t-cash', 8000, '2026-12-08');
      await links.link({ transactionId: 't-cash', expectedUpdatedAt: await version('t-cash'), receiptId: 'r-1', amountMinor: 8000 });
      await expect(
        links.split({ receiptId: 'r-1', entryId: 't-scan', expectedUpdatedAt: await version('t-scan'), parts: [{ ...parts[0], amountMinor: 30000 }, { ...parts[1], amountMinor: 20000 }] }),
      ).rejects.toMatchObject({ code: 'SHARED_RECEIPT' });
    });
  });

  describe('"Already logged this?" (D-94)', () => {
    it('offers close expenses, leaves out income, Pocket Check entries and entries holding the receipt', async () => {
      await addCash('t-close', 48000, '2026-12-07');
      await addCash('t-shop', 9000, '2026-12-09', 'agora ');
      await addCash('t-far', 50000, '2026-12-01');
      await addCash('t-pay', 50000, '2026-12-08', null, 'income');
      const found = await links.findCandidates({ receiptDate: '2026-12-08', totalMinor: 50000, merchant: 'Agora', excludeIds: [] });
      expect(found.map((candidate) => candidate.entry.id)).toEqual(['t-shop', 't-close']);
      const without = await links.findCandidates({ receiptDate: '2026-12-08', totalMinor: 50000, merchant: null, excludeIds: ['t-close'] });
      expect(without).toEqual([]);
      expect(await links.findCandidates({ receiptDate: 'nope', totalMinor: 50000, merchant: null })).toEqual([]);
    });
  });
});
