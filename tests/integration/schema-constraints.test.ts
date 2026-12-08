import { configureConnection, initializeSchema } from '@/db/bootstrap';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const NOW = '2026-12-08T06:00:00.000Z';

interface TxOverrides {
  id?: string;
  amount?: number | string;
  categoryId?: string | null;
  date?: string;
  source?: string;
  receiptId?: string | null;
}

function insertTransaction(db: TestDatabase, overrides: TxOverrides = {}) {
  return db.executor.run(
    `INSERT INTO transactions
       (id, type, amount_minor, currency, category_id, transaction_date, source, receipt_id, created_at, updated_at)
     VALUES (?, 'expense', ?, 'BDT', ?, ?, ?, ?, ?, ?)`,
    [
      overrides.id ?? 'tx-1',
      overrides.amount ?? 120000,
      overrides.categoryId === undefined ? 'cat_groceries' : overrides.categoryId,
      overrides.date ?? '2026-12-08',
      overrides.source ?? 'manual',
      overrides.receiptId ?? null,
      NOW,
      NOW,
    ],
  );
}

describe('schema constraints', () => {
  let db: TestDatabase;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, () => new Date(NOW));
  });

  afterEach(() => db.close());

  it('enforces foreign keys on the connection', async () => {
    await expect(insertTransaction(db, { categoryId: 'cat_missing' })).rejects.toThrow(/FOREIGN KEY/);
  });

  it('accepts a valid integer poisha amount', async () => {
    await insertTransaction(db);
    const row = await db.executor.getFirst<{ amount_minor: number }>('SELECT amount_minor FROM transactions');
    expect(row?.amount_minor).toBe(120000);
  });

  it.each([
    ['fractional', 1200.5],
    ['zero', 0],
    ['negative', -500],
    ['text', 'abc'],
  ])('rejects a %s amount', async (_label, amount) => {
    await expect(insertTransaction(db, { amount })).rejects.toThrow();
  });

  it('stores the largest safe integer amount without precision loss', async () => {
    await insertTransaction(db, { amount: Number.MAX_SAFE_INTEGER });
    const row = await db.executor.getFirst<{ amount_minor: number }>('SELECT amount_minor FROM transactions');
    expect(row?.amount_minor).toBe(Number.MAX_SAFE_INTEGER);
  });

  it.each(['08-12-2026', '2026/12/08', 'today', ''])('rejects malformed transaction date %p', async (date) => {
    await expect(insertTransaction(db, { date })).rejects.toThrow(/CHECK/);
  });

  it('requires receipt_id exactly when source is receipt', async () => {
    await expect(insertTransaction(db, { source: 'receipt' })).rejects.toThrow(/CHECK/);

    await db.executor.run(
      `INSERT INTO receipts (id, ocr_status, created_at, updated_at) VALUES ('r-1', 'completed', ?, ?)`,
      [NOW, NOW],
    );
    await expect(insertTransaction(db, { id: 'tx-2', receiptId: 'r-1' })).rejects.toThrow(/CHECK/);
    await expect(insertTransaction(db, { id: 'tx-3', source: 'receipt', receiptId: 'r-1' })).resolves.toEqual({
      changes: 1,
    });
  });

  it('prevents duplicate creation on retry via stable ids', async () => {
    await insertTransaction(db);
    await expect(insertTransaction(db)).rejects.toThrow(/UNIQUE|PRIMARY KEY/);

    const retry = await db.executor.run(
      `INSERT OR IGNORE INTO transactions
         (id, type, amount_minor, transaction_date, source, created_at, updated_at)
       VALUES ('tx-1', 'expense', 120000, '2026-12-08', 'manual', ?, ?)`,
      [NOW, NOW],
    );
    expect(retry.changes).toBe(0);
    const count = await db.executor.getFirst<{ n: number }>('SELECT count(*) AS n FROM transactions');
    expect(count?.n).toBe(1);
  });

  it('rolls back every write in a failed transaction', async () => {
    const attempt = db.executor.transaction(async (tx) => {
      await tx.run(`INSERT INTO receipts (id, ocr_status, created_at, updated_at) VALUES ('r-9', 'completed', ?, ?)`, [
        NOW,
        NOW,
      ]);
      await tx.run(
        `INSERT INTO receipt_items (id, receipt_id, line_no, name, total_minor, created_at)
         VALUES ('i-1', 'r-9', 0, 'Rice', 50000, ?)`,
        [NOW],
      );
      throw new Error('simulated failure after partial writes');
    });

    await expect(attempt).rejects.toThrow('simulated failure');
    const receipts = await db.executor.getFirst<{ n: number }>('SELECT count(*) AS n FROM receipts');
    const items = await db.executor.getFirst<{ n: number }>('SELECT count(*) AS n FROM receipt_items');
    expect(receipts?.n).toBe(0);
    expect(items?.n).toBe(0);
  });

  it('requires interval_days only for custom recurring frequency', async () => {
    const insert = (id: string, frequency: string, intervalDays: number | null) =>
      db.executor.run(
        `INSERT INTO recurring_expenses
           (id, name, amount_minor, frequency, interval_days, start_date, next_due_date, origin, created_at, updated_at)
         VALUES (?, 'Internet', 150000, ?, ?, '2026-12-01', '2027-01-01', 'manual', ?, ?)`,
        [id, frequency, intervalDays, NOW, NOW],
      );

    await expect(insert('re-1', 'monthly', null)).resolves.toEqual({ changes: 1 });
    await expect(insert('re-2', 'custom', 10)).resolves.toEqual({ changes: 1 });
    await expect(insert('re-3', 'custom', null)).rejects.toThrow(/CHECK/);
    await expect(insert('re-4', 'monthly', 30)).rejects.toThrow(/CHECK/);
  });
});
