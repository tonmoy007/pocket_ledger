import { configureConnection } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';

import { insertEntry, insertLink, insertReceipt, MAIN, STAMP } from '../helpers/item-categories';
import { createTestDatabase } from '../helpers/node-sqlite-executor';

describe('migration 017 (typed items, D-271)', () => {
  it('keeps every entry, receipt, item and part of an older ledger, and takes each receipt for a real one', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await migrate(db.executor, MIGRATIONS.slice(0, 16));
      for (const id of [MAIN, 'cat_household']) {
        await db.executor.run("INSERT INTO categories (id, name, icon, color, type, created_at, updated_at) VALUES (?, ?, 'x', '#000000', 'expense', ?, ?)", [id, id, STAMP, STAMP]);
      }
      await insertReceipt(db.executor, 'r', {
        total: 10_000,
        tax: null,
        discount: null,
        rounding: null,
        lines: [
          { total: 6_000, category: MAIN, band: 'sure' },
          { total: 4_000, category: 'cat_household', band: 'sure' },
        ],
      });
      await insertEntry(db.executor, 'e', 10_000);
      await insertLink(db.executor, 'l', 'e', 'r');
      await insertEntry(db.executor, 'plain', 700);

      const tables = ['transactions', 'receipt_items', 'transaction_receipts', 'entry_categories', 'categories'];
      const read = () => Promise.all(tables.map((table) => db.executor.getAll(`SELECT * FROM ${table} ORDER BY 1, 2`)));
      const [before, receipts] = [await read(), await db.executor.getAll<object>('SELECT * FROM receipts')];
      await migrate(db.executor, MIGRATIONS.slice(0, 17));

      expect(before[3]).toHaveLength(2);
      expect(await read()).toEqual(before);
      expect(await db.executor.getAll('SELECT * FROM receipts')).toEqual(receipts.map((row) => ({ ...row, typed: 0 })));
      await expect(db.executor.run("UPDATE receipts SET typed = 2 WHERE id = 'r'")).rejects.toThrow();
      expect(await db.executor.getAll('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
      expect(await db.executor.getAll('PRAGMA foreign_key_check')).toEqual([]);
    } finally {
      db.close();
    }
  });
});
