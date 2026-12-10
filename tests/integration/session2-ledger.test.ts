import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import { createExportRepository } from '@/db/repositories/export-repository';
import { createReceiptRepository } from '@/db/repositories/receipt-repository';
import { csvFileName } from '@/domain/export/transactions-csv';
import { NO_FILTER, customRangeFilter } from '@/domain/transaction/transaction-query';
import { createLedgerService } from '@/services/ledger-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const NOW = new Date(2026, 11, 9, 12, 0, 0);
const clock = () => NOW;
const STAMP = NOW.toISOString();

describe('session 2 ledger reads', () => {
  let db: TestDatabase;

  async function insert(id: string, source: string, date: string, amountMinor: number, deleted = false, receiptId: string | null = null) {
    await db.executor.run(
      `INSERT INTO transactions (id, type, amount_minor, category_id, transaction_date, source, receipt_id, created_at, updated_at, deleted_at)
       VALUES (?, 'expense', ?, 'cat_food', ?, ?, ?, ?, ?, ?)`,
      [id, amountMinor, date, source, receiptId, STAMP, STAMP, deleted ? STAMP : null],
    );
  }

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    await db.executor.run(
      `INSERT INTO receipts (id, merchant, total_minor, ocr_status, part_count, created_at, updated_at)
       VALUES ('r1', 'Agora', 3000, 'completed', 2, ?, ?)`,
      [STAMP, STAMP],
    );
    await insert('t-manual', 'manual', '2026-12-01', 1000);
    await insert('t-voice', 'voice', '2026-12-05', 2000);
    await insert('t-receipt', 'receipt', '2026-12-07', 3000, false, 'r1');
    await db.executor.run(
      `INSERT INTO transaction_receipts (id, transaction_id, receipt_id, amount_minor, created_at, updated_at)
       VALUES ('l1', 't-receipt', 'r1', NULL, ?, ?)`,
      [STAMP, STAMP],
    );
    await insert('t-old', 'manual', '2026-11-30', 4000);
    await insert('t-deleted', 'voice', '2026-12-05', 5000, true);
  });

  afterEach(() => db.close());

  describe('list filters', () => {
    const ledger = () => createLedgerService(db.executor, clock);

    it('filters by source', async () => {
      const page = await ledger().listTransactions({ ...NO_FILTER, source: 'voice' }, null);
      expect(page.items.map((item) => item.id)).toEqual(['t-voice']);
      expect(await ledger().summarizeTransactions({ ...NO_FILTER, source: 'receipt' })).toEqual({ count: 1, expenseMinor: 3000, incomeMinor: 0 });
    });

    it('filters by a custom range, both ends included', async () => {
      const filter = customRangeFilter(NO_FILTER, '2026-12-05', '2026-12-01');
      const page = await ledger().listTransactions(filter, null);
      expect(page.items.map((item) => item.id)).toEqual(['t-voice', 't-manual']);
      expect(await ledger().summarizeTransactions({ ...filter, source: 'manual' })).toEqual({ count: 1, expenseMinor: 1000, incomeMinor: 0 });
    });
  });

  describe('CSV of a period', () => {
    it('exports only live entries dated inside the range', async () => {
      const rows = await createExportRepository(db.executor).listTransactions({ from: '2026-12-01', to: '2026-12-31' });
      expect(rows.map((row) => row.id)).toEqual(['t-manual', 't-voice', 't-receipt']);
      expect((await createExportRepository(db.executor).listTransactions()).map((row) => row.id)).toEqual([
        't-old',
        't-manual',
        't-voice',
        't-receipt',
      ]);
    });

    it('names the file after the period', () => {
      expect(csvFileName('2026-12-10', { from: '2026-12-01', to: '2026-12-31' })).toBe('pocketledger-transactions-2026-12-01-to-2026-12-31.csv');
      expect(csvFileName('2026-12-10')).toBe('pocketledger-transactions-2026-12-10.csv');
    });
  });

  describe('receipt photos on the detail screen', () => {
    it('lists kept photos in capture order', async () => {
      for (const [id, part] of [
        ['img-2', 2],
        ['img-1', 1],
      ] as const) {
        await db.executor.run(
          'INSERT INTO receipt_images (id, receipt_id, part_no, path, width, height, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [id, 'r1', part, `receipts/r1/part-${part}.jpg`, 1080, 2400, STAMP],
        );
      }
      const detail = await createLedgerService(db.executor, clock).getTransaction('t-receipt');
      expect(detail?.receipts[0]?.photos).toEqual([
        { partNo: 1, path: 'receipts/r1/part-1.jpg', width: 1080, height: 2400 },
        { partNo: 2, path: 'receipts/r1/part-2.jpg', width: 1080, height: 2400 },
      ]);
    });

    it('has no photos when they were not kept', async () => {
      const receipt = await createReceiptRepository(db.executor).findDetail('r1');
      expect(receipt).toMatchObject({ partCount: 2, photos: [] });
    });
  });
});

describe('migration 006', () => {
  it('upgrades a version 5 ledger, keeping every row, and adds the cache and indexes', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await migrate(db.executor, MIGRATIONS.slice(0, 5));
      await db.executor.run(
        `INSERT INTO transactions (id, type, amount_minor, transaction_date, source, created_at, updated_at)
         VALUES ('t1', 'expense', 100, '2026-12-01', 'manual', ?, ?)`,
        [STAMP, STAMP],
      );
      const result = await migrate(db.executor, MIGRATIONS.slice(0, 6));
      expect(result.applied).toEqual([6]);
      expect(await db.executor.getAll('SELECT id FROM transactions')).toEqual([{ id: 't1' }]);
      expect(await db.executor.getAll('SELECT count(*) AS n FROM derived_cache')).toEqual([{ n: 0 }]);
      const indexes = await db.executor.getAll<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'transactions' AND name LIKE 'idx_%' ORDER BY name",
      );
      expect(indexes.map((row) => row.name)).toEqual(
        expect.arrayContaining(['idx_transactions_live_order', 'idx_transactions_totals']),
      );
      expect(indexes.map((row) => row.name)).not.toContain('idx_transactions_deleted');
      expect(await db.executor.getAll('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    } finally {
      db.close();
    }
  });

  it('keeps derived_cache out of ledger_version: caching never invalidates itself', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await migrate(db.executor);
      const triggers = await db.executor.getAll("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'derived_cache'");
      expect(triggers).toEqual([]);
    } finally {
      db.close();
    }
  });
});
