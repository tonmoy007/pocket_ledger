import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { ManualEntryInput } from '@/domain/transaction/manual-entry';
import { createTransactionService, TransactionSaveError, type TransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const NOW = new Date(2026, 11, 8, 12, 0, 0);

function entry(overrides: Partial<ManualEntryInput> = {}): ManualEntryInput {
  return {
    id: 'tx-1',
    type: 'expense',
    amountMinor: 25000,
    categoryId: 'cat_food',
    transactionDate: '2026-12-08',
    merchant: '  Karim Tea Stall ',
    description: 'Tea and snacks',
    notes: null,
    ...overrides,
  };
}

describe('transaction service: manual entry', () => {
  let db: TestDatabase;
  let service: TransactionService;
  let logIds: number;

  const count = async (table: string) =>
    (await db.executor.getFirst<{ n: number }>(`SELECT count(*) AS n FROM ${table}`))?.n ?? -1;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, () => NOW);
    logIds = 0;
    service = createTransactionService({ db: db.executor, newId: () => `log-${++logIds}`, clock: () => NOW });
  });

  afterEach(() => db.close());

  it('saves an expense with its merchant key and an action log entry', async () => {
    await expect(service.addManual(entry())).resolves.toEqual({ status: 'saved', transactionId: 'tx-1', itemListId: null });

    const row = await db.executor.getFirst<Record<string, unknown>>('SELECT * FROM transactions');
    expect(row).toMatchObject({
      id: 'tx-1',
      type: 'expense',
      amount_minor: 25000,
      currency: 'BDT',
      category_id: 'cat_food',
      merchant: 'Karim Tea Stall',
      merchant_key: 'karim tea stall',
      description: 'Tea and snacks',
      notes: null,
      transaction_date: '2026-12-08',
      source: 'manual',
      receipt_id: null,
      created_at: NOW.toISOString(),
      deleted_at: null,
    });

    const log = await db.executor.getFirst<{ id: string; entity_id: string; action_type: string; new_data: string }>(
      'SELECT id, entity_id, action_type, new_data FROM action_logs',
    );
    expect(log).toMatchObject({ id: 'log-1', entity_id: 'tx-1', action_type: 'create' });
    expect(JSON.parse(log?.new_data ?? '{}')).toMatchObject({ amountMinor: 25000, source: 'manual' });
  });

  it('saves income under an income category or one for both', async () => {
    await service.addManual(entry({ id: 'tx-salary', type: 'income', amountMinor: 5_000_000, categoryId: 'cat_salary', merchant: null }));
    await service.addManual(entry({ id: 'tx-other', type: 'income', amountMinor: 120050, categoryId: 'cat_other', merchant: null }));

    const listed = await createTransactionRepository(db.executor).listRecent(10);
    expect(listed.map((item) => [item.id, item.type, item.amountMinor, item.source])).toEqual(
      expect.arrayContaining([
        ['tx-salary', 'income', 5_000_000, 'manual'],
        ['tx-other', 'income', 120050, 'manual'],
      ]),
    );
  });

  it('refuses a category of the other type, and one that was deleted', async () => {
    await expect(service.addManual(entry({ type: 'income', categoryId: 'cat_food' }))).rejects.toMatchObject({
      code: 'CATEGORY_NOT_FOUND',
    });
    await db.executor.run("UPDATE categories SET deleted_at = ? WHERE id = 'cat_food'", [NOW.toISOString()]);
    await expect(service.addManual(entry())).rejects.toBeInstanceOf(TransactionSaveError);
    await expect(service.addManual(entry({ categoryId: 'cat_missing' }))).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
    expect(await count('transactions')).toBe(0);
    expect(await count('action_logs')).toBe(0);
  });

  it('names the invalid fields and writes nothing', async () => {
    const error = await service
      .addManual({ ...entry(), amountMinor: 0, transactionDate: '2026-13-01', source: 'receipt' })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TransactionSaveError);
    expect(error).toMatchObject({ code: 'INVALID_INPUT' });
    expect((error as TransactionSaveError).fields).toEqual(expect.arrayContaining(['amountMinor', 'transactionDate']));
    await expect(service.addManual('not an entry')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await count('transactions')).toBe(0);
  });

  it('writes a retried save only once', async () => {
    await service.addManual(entry());
    await expect(service.addManual(entry({ amountMinor: 99900 }))).resolves.toEqual({ status: 'already_saved', transactionId: 'tx-1', itemListId: null });
    expect(await count('transactions')).toBe(1);
    expect(await count('action_logs')).toBe(1);
    const row = await db.executor.getFirst<{ amount_minor: number }>('SELECT amount_minor FROM transactions');
    expect(row?.amount_minor).toBe(25000);
  });

  it('rolls back the entry when the action log cannot be written', async () => {
    const stuck = createTransactionService({ db: db.executor, newId: () => 'log-same', clock: () => NOW });
    await stuck.addManual(entry());
    await expect(stuck.addManual(entry({ id: 'tx-2' }))).rejects.toThrow();
    expect(await count('transactions')).toBe(1);
    expect(await db.executor.getFirst<{ id: string }>("SELECT id FROM transactions WHERE id = 'tx-2'")).toBeNull();
  });

  it('finds possible duplicates by date, amount and type, whatever the source', async () => {
    await service.addManual(entry());
    await db.executor.run(
      `INSERT INTO receipts (id, merchant, receipt_date, total_minor, ocr_status, created_at, updated_at)
       VALUES ('r-1', 'Shop', '2026-12-08', 25000, 'completed', ?, ?)`,
      [NOW.toISOString(), NOW.toISOString()],
    );
    await createTransactionRepository(db.executor).insert(
      {
        id: 'tx-receipt',
        type: 'expense',
        amountMinor: 25000,
        categoryId: 'cat_groceries',
        merchant: 'Shop',
        description: null,
        notes: null,
        transactionDate: '2026-12-08',
        source: 'receipt',
        receiptId: 'r-1',
      },
      NOW.toISOString(),
    );

    const matches = await service.findPossibleDuplicates('2026-12-08', 25000, 'expense');
    expect(matches.map((match) => match.source).sort()).toEqual(['manual', 'receipt']);
    expect(await service.findPossibleDuplicates('2026-12-08', 25000, 'income')).toEqual([]);
    expect(await service.findPossibleDuplicates('2026-12-07', 25000, 'expense')).toEqual([]);
  });

  it('keeps the largest amount exactly', async () => {
    await service.addManual(entry({ amountMinor: 99_999_999_999 }));
    const row = await db.executor.getFirst<{ amount_minor: number }>('SELECT amount_minor FROM transactions');
    expect(row?.amount_minor).toBe(99_999_999_999);
  });
});
