import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import { createReceiptRepository } from '@/db/repositories/receipt-repository';
import { parseReceipt } from '@/domain/receipt/parse-receipt';
import type { SaveReceiptInput } from '@/domain/receipt/receipt-input';
import { evaluateForm, formFromParsed } from '@/domain/receipt/review-form';
import { createReceiptService, ReceiptSaveError, type ReceiptImageStore, type ReceiptService } from '@/services/receipt-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const NOW = new Date(2026, 11, 8, 12, 0, 0);

function memoryImageStore() {
  const stored = new Map<string, string[]>();
  const discarded: string[] = [];
  let failPersist = false;
  const store: ReceiptImageStore = {
    persist: async (receiptId, uris) => {
      if (failPersist) throw new Error('disk full');
      const paths = uris.map((_, index) => `receipts/${receiptId}/part-${index + 1}.jpg`);
      stored.set(receiptId, paths);
      return paths;
    },
    remove: async (receiptId) => {
      stored.delete(receiptId);
    },
    discard: async (uris) => {
      discarded.push(...uris);
    },
  };
  return { store, stored, discarded, failNextPersist: () => (failPersist = true) };
}

function input(overrides: Partial<SaveReceiptInput> = {}): SaveReceiptInput {
  return {
    receiptId: 'r-1',
    transactionId: 't-1',
    merchant: '  Freshmart Super Shop Ltd. ',
    receiptDate: '2026-12-05',
    categoryId: 'cat_groceries',
    items: [
      { id: 'i-1', name: 'Miniket Rice 5kg', quantity: 1, unitPriceMinor: 42000, totalMinor: 42000 },
      { id: 'i-2', name: 'Onion Local', quantity: 1.25, unitPriceMinor: 6000, totalMinor: 7500 },
      { id: 'i-3', name: 'Item Discount', quantity: null, unitPriceMinor: null, totalMinor: -1500 },
    ],
    subtotalMinor: 48000,
    taxMinor: 2400,
    discountMinor: null,
    roundingMinor: -40,
    totalMinor: 50360,
    ocrStatus: 'completed',
    rawOcrText: 'FRESHMART\nMiniket Rice 5kg 1 420.00 420.00',
    images: [
      { id: 'img-1', uri: 'file:///cache/a.jpg', width: 1600, height: 2100 },
      { id: 'img-2', uri: 'file:///cache/b.jpg', width: 1600, height: 2200 },
    ],
    ...overrides,
  };
}

describe('receipt service', () => {
  let db: TestDatabase;
  let images: ReturnType<typeof memoryImageStore>;
  let keepImages: boolean;
  let service: ReceiptService;
  let ids: number;

  const count = async (table: string) =>
    (await db.executor.getFirst<{ n: number }>(`SELECT count(*) AS n FROM ${table}`))?.n ?? -1;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, () => NOW);
    images = memoryImageStore();
    keepImages = true;
    ids = 0;
    service = createReceiptService({
      db: db.executor,
      imageStore: images.store,
      newId: () => `log-${++ids}`,
      keepImages: () => keepImages,
      clock: () => NOW,
    });
  });

  afterEach(() => db.close());

  it('writes the receipt, its lines, its photos and one expense', async () => {
    const result = await service.save(input());
    expect(result).toEqual({ status: 'saved', receiptId: 'r-1', transactionId: 't-1', savedAt: NOW.toISOString() });
    // The saved-at stamp is what an immediate delete (Undo after saving) must present.
    const stored = await db.executor.getFirst<{ updated_at: string }>('SELECT updated_at FROM transactions');
    expect(stored?.updated_at).toBe(result.savedAt);

    const receipt = await db.executor.getFirst<Record<string, unknown>>('SELECT * FROM receipts');
    expect(receipt).toMatchObject({
      id: 'r-1',
      merchant: 'Freshmart Super Shop Ltd.',
      receipt_date: '2026-12-05',
      subtotal_minor: 48000,
      tax_minor: 2400,
      discount_minor: null,
      rounding_minor: -40,
      total_minor: 50360,
      currency: 'BDT',
      image_path: 'receipts/r-1/part-1.jpg',
      ocr_status: 'completed',
      part_count: 2,
    });

    const items = await db.executor.getAll<{ line_no: number; name: string; quantity: number | null; total_minor: number }>(
      'SELECT line_no, name, quantity, total_minor FROM receipt_items ORDER BY line_no',
    );
    expect(items).toEqual([
      { line_no: 0, name: 'Miniket Rice 5kg', quantity: 1, total_minor: 42000 },
      { line_no: 1, name: 'Onion Local', quantity: 1.25, total_minor: 7500 },
      { line_no: 2, name: 'Item Discount', quantity: null, total_minor: -1500 },
    ]);

    const parts = await db.executor.getAll<{ part_no: number; path: string }>(
      'SELECT part_no, path FROM receipt_images ORDER BY part_no',
    );
    expect(parts).toEqual([
      { part_no: 1, path: 'receipts/r-1/part-1.jpg' },
      { part_no: 2, path: 'receipts/r-1/part-2.jpg' },
    ]);

    const transaction = await db.executor.getFirst<Record<string, unknown>>('SELECT * FROM transactions');
    expect(transaction).toMatchObject({
      id: 't-1',
      type: 'expense',
      amount_minor: 50360,
      currency: 'BDT',
      category_id: 'cat_groceries',
      merchant: 'Freshmart Super Shop Ltd.',
      merchant_key: 'freshmart super shop',
      transaction_date: '2026-12-05',
      source: 'receipt',
      receipt_id: 'r-1',
      deleted_at: null,
    });

    const log = await db.executor.getFirst<{ entity_id: string; action_type: string; previous_data: string | null }>(
      'SELECT entity_id, action_type, previous_data FROM action_logs',
    );
    expect(log).toEqual({ entity_id: 't-1', action_type: 'create', previous_data: null });
    expect(images.discarded).toEqual(['file:///cache/a.jpg', 'file:///cache/b.jpg']);
  });

  it('stores a receipt as it was read: weights, a line discount and a total rounded up', async () => {
    const rows = [
      'SAMPLE FAMILY MART',
      'INVOICE DATE : 05-Dec-2026 21:40:56',
      'Sl Description Qty MRP Dis Amt Amount',
      '1 30001 0.3813 170.00 0.00 64.82',
      'Onion Big',
      '2 30002 1.0000 790.00 50.00 790.00',
      'Milk Powder 1kg',
      '3 30003 12.0000 11.00 0.00 132.00',
      'Brown Egg Pc',
      'Sub-Total: 986.82',
      'Discount: 50.00',
      'VAT: 0.00',
      'Net Amount: 937.00',
      'Paid Amount: 0.00',
      'Change Amount: 0.00',
      'CITY BANK 937.00',
    ];
    const parsed = parseReceipt(rows.map((text) => ({ text, cells: [text] })), { today: '2026-12-08' });
    let line = 0;
    const form = formFromParsed(parsed, { today: '2026-12-08', categoryId: 'cat_groceries', newId: () => `line-${++line}` });
    const checked = evaluateForm(form, '2026-12-08');
    expect(checked.canSave).toBe(true);
    expect(checked.reconcile.status).toBe('matched');

    await service.save(
      input({
        merchant: form.merchant,
        receiptDate: form.date,
        items: [...checked.items],
        subtotalMinor: checked.subtotalMinor,
        taxMinor: checked.taxMinor,
        discountMinor: checked.discountMinor,
        roundingMinor: checked.roundingMinor,
        totalMinor: checked.totalMinor ?? 0,
        rawOcrText: rows.join('\n'),
      }),
    );

    const stored = await createReceiptRepository(db.executor).findDetail('r-1');
    expect(stored).toMatchObject({
      merchant: 'SAMPLE FAMILY MART',
      receiptDate: '2026-12-05',
      subtotalMinor: 98682,
      taxMinor: 0,
      discountMinor: 5000,
      roundingMinor: null,
      totalMinor: 93700,
    });
    expect(stored?.items.map((item) => [item.name, item.quantity, item.unitPriceMinor, item.totalMinor])).toEqual([
      ['Onion Big', 0.3813, 17000, 6482],
      ['Milk Powder 1kg', 1, 79000, 79000],
      ['Brown Egg Pc', 12, 1100, 13200],
    ]);
    expect(await count('transactions')).toBe(1);
    expect(await db.executor.getFirst('SELECT amount_minor, transaction_date, merchant FROM transactions')).toEqual({
      amount_minor: 93700,
      transaction_date: '2026-12-05',
      merchant: 'SAMPLE FAMILY MART',
    });
  });

  it('uses the total exactly as given, even when the lines do not add up to it', async () => {
    await service.save(input({ totalMinor: 99900 }));
    const transaction = await db.executor.getFirst<{ amount_minor: number }>('SELECT amount_minor FROM transactions');
    const receipt = await db.executor.getFirst<{ total_minor: number; subtotal_minor: number }>('SELECT total_minor, subtotal_minor FROM receipts');
    expect(transaction?.amount_minor).toBe(99900);
    expect(receipt).toEqual({ total_minor: 99900, subtotal_minor: 48000 });
  });

  it('does not create a second receipt or expense on retry', async () => {
    await service.save(input());
    const retry = await service.save(input());
    expect(retry.status).toBe('already_saved');
    expect(await count('receipts')).toBe(1);
    expect(await count('transactions')).toBe(1);
    expect(await count('receipt_items')).toBe(3);
    // The entry's create and its whole-receipt link (D-91), one group.
    expect(await count('action_logs')).toBe(2);
    expect(await count('transaction_receipts')).toBe(1);
  });

  it('leaves nothing behind when a line fails inside the transaction', async () => {
    const broken = input({
      items: [
        { id: 'dup', name: 'Rice', quantity: 1, unitPriceMinor: 42000, totalMinor: 42000 },
        { id: 'dup', name: 'Milk', quantity: 1, unitPriceMinor: 9500, totalMinor: 9500 },
      ],
    });
    await expect(service.save(broken)).rejects.toThrow(/UNIQUE|PRIMARY KEY/);
    expect(await count('receipts')).toBe(0);
    expect(await count('receipt_items')).toBe(0);
    expect(await count('receipt_images')).toBe(0);
    expect(await count('transactions')).toBe(0);
    expect(await count('action_logs')).toBe(0);
    expect(images.stored.size).toBe(0);
    expect(images.discarded).toEqual([]);

    await expect(service.save(input())).resolves.toMatchObject({ status: 'saved' });
  });

  it('keeps no photos when the user chose to delete them after saving', async () => {
    keepImages = false;
    await service.save(input());
    expect(images.stored.size).toBe(0);
    expect(await count('receipt_images')).toBe(0);
    const receipt = await db.executor.getFirst<{ image_path: string | null; part_count: number }>('SELECT image_path, part_count FROM receipts');
    expect(receipt).toEqual({ image_path: null, part_count: 2 });
    expect(images.discarded).toHaveLength(2);
  });

  it('saves a receipt that was typed in without photos', async () => {
    await service.save(input({ images: [], ocrStatus: 'failed', rawOcrText: null, items: [] }));
    const receipt = await db.executor.getFirst<{ ocr_status: string; part_count: number; raw_ocr_text: string | null }>(
      'SELECT ocr_status, part_count, raw_ocr_text FROM receipts',
    );
    expect(receipt).toEqual({ ocr_status: 'failed', part_count: 0, raw_ocr_text: null });
    expect(await count('transactions')).toBe(1);
  });

  it('writes nothing when the photos cannot be stored', async () => {
    images.failNextPersist();
    await expect(service.save(input())).rejects.toMatchObject({ code: 'IMAGE_STORE_FAILED' });
    expect(await count('receipts')).toBe(0);
    expect(await count('transactions')).toBe(0);
  });

  it.each([
    ['a zero total', { totalMinor: 0 }, 'totalMinor'],
    ['a fractional total', { totalMinor: 1200.5 }, 'totalMinor'],
    ['a negative tax', { taxMinor: -5 }, 'taxMinor'],
    ['an impossible date', { receiptDate: '2026-02-30' }, 'receiptDate'],
    ['a misformatted date', { receiptDate: '05/12/2026' }, 'receiptDate'],
    ['an unnamed line', { items: [{ id: 'i', name: '  ', quantity: null, unitPriceMinor: null, totalMinor: 100 }] }, 'items.0.name'],
    ['a zero quantity', { items: [{ id: 'i', name: 'Rice', quantity: 0, unitPriceMinor: null, totalMinor: 100 }] }, 'items.0.quantity'],
    ['an unknown OCR status', { ocrStatus: 'pending' as never }, 'ocrStatus'],
  ])('rejects %s before writing anything', async (_label, overrides, field) => {
    const error = await service.save(input(overrides)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ReceiptSaveError);
    expect(error).toMatchObject({ code: 'INVALID_INPUT' });
    expect((error as ReceiptSaveError).fields).toContain(field);
    expect(await count('receipts')).toBe(0);
    expect(images.stored.size).toBe(0);
  });

  it('rejects a receipt dated after today', async () => {
    await expect(service.save(input({ receiptDate: '2026-12-09' }))).rejects.toMatchObject({ code: 'DATE_IN_FUTURE' });
    await expect(service.save(input({ receiptDate: '2026-12-08' }))).resolves.toMatchObject({ status: 'saved' });
  });

  it.each(['cat_missing', 'cat_salary'])('rejects category %p and rolls back', async (categoryId) => {
    await expect(service.save(input({ categoryId }))).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
    expect(await count('receipts')).toBe(0);
    expect(images.stored.size).toBe(0);
  });

  it('rejects a deleted category', async () => {
    await db.executor.run("UPDATE categories SET deleted_at = '2026-12-01T00:00:00.000Z' WHERE id = 'cat_groceries'");
    await expect(service.save(input())).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
  });

  it('finds existing expenses with the same date and amount, from any source', async () => {
    const transactions = createTransactionRepository(db.executor);
    const base = { type: 'expense' as const, categoryId: 'cat_groceries', description: null, notes: null, receiptId: null };
    await transactions.insert({ ...base, id: 'v-1', amountMinor: 50360, merchant: 'Freshmart', transactionDate: '2026-12-05', source: 'voice' }, 'n');
    await transactions.insert({ ...base, id: 'm-1', amountMinor: 50360, merchant: null, transactionDate: '2026-12-04', source: 'manual' }, 'n');
    await transactions.insert({ ...base, id: 'm-2', amountMinor: 50361, merchant: null, transactionDate: '2026-12-05', source: 'manual' }, 'n');
    await transactions.insert({ ...base, id: 'in-1', type: 'income', amountMinor: 50360, merchant: null, transactionDate: '2026-12-05', source: 'manual' }, 'n');
    await db.executor.run("INSERT INTO transactions (id, type, amount_minor, transaction_date, source, created_at, updated_at, deleted_at) VALUES ('d-1', 'expense', 50360, '2026-12-05', 'manual', 'n', 'n', 'n')");

    expect(await service.findPossibleDuplicates('2026-12-05', 50360)).toEqual([{ id: 'v-1', source: 'voice', merchant: 'Freshmart' }]);
    expect(await service.findPossibleDuplicates('2026-12-06', 50360)).toEqual([]);
  });

  it('lists saved receipts newest first with their category and line count', async () => {
    await service.save(input());
    await service.save(input({ receiptId: 'r-2', transactionId: 't-2', receiptDate: '2026-12-07', merchant: null, items: [], images: [] }));
    const list = await createTransactionRepository(db.executor).listRecent(10);
    expect(list.map((row) => row.id)).toEqual(['t-2', 't-1']);
    expect(list[1]).toMatchObject({
      amountMinor: 50360,
      categoryName: 'Groceries',
      categoryIcon: 'cart',
      categoryIsDefault: true,
      merchant: 'Freshmart Super Shop Ltd.',
      source: 'receipt',
      receiptItemCount: 3,
    });
    expect(list[0]).toMatchObject({ merchant: null, receiptItemCount: 0 });
  });
});
