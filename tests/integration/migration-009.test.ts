import { configureConnection } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';

import { createTestDatabase } from '../helpers/node-sqlite-executor';

const STAMP = '2026-12-01T00:00:00.000Z';
const GONE = '2026-12-02T00:00:00.000Z';

describe('migration 009 (receipts and entries, D-91, D-100)', () => {
  it('links every scanned entry to its receipt, deleted ones as deleted links', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await migrate(db.executor, MIGRATIONS.slice(0, 8));
      for (const [id, deleted] of [
        ['r1', null],
        ['r2', GONE],
      ] as const) {
        await db.executor.run(
          `INSERT INTO receipts (id, total_minor, ocr_status, created_at, updated_at, deleted_at) VALUES (?, 5000, 'completed', ?, ?, ?)`,
          [id, STAMP, STAMP, deleted],
        );
        await db.executor.run(
          `INSERT INTO receipt_items (id, receipt_id, line_no, name, total_minor, created_at) VALUES (?, ?, 0, 'Rice', 5000, ?)`,
          [`i-${id}`, id, STAMP],
        );
      }
      const entry = (id: string, receiptId: string | null, deleted: string | null) =>
        db.executor.run(
          `INSERT INTO transactions (id, type, amount_minor, transaction_date, source, receipt_id, created_at, updated_at, deleted_at)
           VALUES (?, 'expense', 5000, '2026-12-01', ?, ?, ?, ?, ?)`,
          [id, receiptId === null ? 'manual' : 'receipt', receiptId, STAMP, deleted ?? STAMP, deleted],
        );
      await entry('t1', 'r1', null);
      await entry('t2', 'r2', GONE);
      await entry('t3', null, null);

      const result = await migrate(db.executor, MIGRATIONS.slice(0, 9));
      expect(result.applied).toEqual([9]);
      expect(await db.executor.getAll('SELECT id, transaction_id, receipt_id, amount_minor, deleted_at FROM transaction_receipts ORDER BY id')).toEqual([
        { id: 'trl_t1', transaction_id: 't1', receipt_id: 'r1', amount_minor: null, deleted_at: null },
        { id: 'trl_t2', transaction_id: 't2', receipt_id: 'r2', amount_minor: null, deleted_at: GONE },
      ]);
      expect(await db.executor.getAll('SELECT source_part, source_box FROM receipt_items')).toEqual([
        { source_part: null, source_box: null },
        { source_part: null, source_box: null },
      ]);
      expect(await db.executor.getAll('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
      expect(await db.executor.getAll('PRAGMA foreign_key_check')).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('keeps one live link per pair, valid amounts and boxes, and bumps the ledger version', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await migrate(db.executor, MIGRATIONS);
      await db.executor.run(
        `INSERT INTO receipts (id, total_minor, ocr_status, created_at, updated_at) VALUES ('r1', 5000, 'completed', ?, ?)`,
        [STAMP, STAMP],
      );
      await db.executor.run(
        `INSERT INTO transactions (id, type, amount_minor, transaction_date, source, created_at, updated_at)
         VALUES ('t1', 'expense', 5000, '2026-12-01', 'manual', ?, ?)`,
        [STAMP, STAMP],
      );
      const link = (id: string, amount: number | null, deletedAt: string | null = null) =>
        db.executor.run(
          `INSERT INTO transaction_receipts (id, transaction_id, receipt_id, amount_minor, created_at, updated_at, deleted_at)
           VALUES (?, 't1', 'r1', ?, ?, ?, ?)`,
          [id, amount, STAMP, STAMP, deletedAt],
        );
      const version = async () => (await db.executor.getFirst<{ v: number }>('SELECT ledger_version AS v FROM ledger_state'))?.v ?? -1;

      const before = await version();
      await link('l1', null, GONE);
      expect(await version()).toBe(before + 1);
      await link('l2', 2000);
      await expect(link('l3', 1000)).rejects.toThrow();
      await expect(link('l4', 0, GONE)).rejects.toThrow();
      await expect(
        db.executor.run("INSERT INTO transaction_receipts (id, transaction_id, receipt_id, created_at, updated_at) VALUES ('x', 'nope', 'r1', ?, ?)", [STAMP, STAMP]),
      ).rejects.toThrow();
      const item = (id: string, part: number | null, box: string | null) =>
        db.executor.run(
          `INSERT INTO receipt_items (id, receipt_id, line_no, name, total_minor, source_part, source_box, created_at)
           VALUES (?, 'r1', ?, 'Rice', 100, ?, ?, ?)`,
          [id, Number(id.slice(1)), part, box, STAMP],
        );
      await item('i1', 1, '{"left":0.1,"top":0.2,"right":0.9,"bottom":0.25}');
      await expect(item('i2', 9, null)).rejects.toThrow();
      await expect(item('i3', 1, 'not json')).rejects.toThrow();
    } finally {
      db.close();
    }
  });
});
