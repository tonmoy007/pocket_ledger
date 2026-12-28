import { configureConnection } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';

import { insertReceipt, MAIN, STAMP } from '../helpers/item-categories';
import { createTestDatabase } from '../helpers/node-sqlite-executor';

describe('migration 018 (item prices, D-300 and D-302)', () => {
  it('keeps every line and purchase of an older ledger, without a discount and not checked', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await migrate(db.executor, MIGRATIONS.slice(0, 17));
      await db.executor.run("INSERT INTO categories (id, name, icon, color, type, created_at, updated_at) VALUES (?, 'x', 'x', '#000000', 'expense', ?, ?)", [MAIN, STAMP, STAMP]);
      await insertReceipt(db.executor, 'r', { total: 6_000, tax: null, discount: null, rounding: null, lines: [{ total: 6_000, category: MAIN, band: 'sure' }] });
      const line = await db.executor.getFirst<{ id: string }>('SELECT id FROM receipt_items');
      await db.executor.run("INSERT INTO items (id, name, created_at, updated_at) VALUES ('i', 'Rice', ?, ?)", [STAMP, STAMP]);
      await db.executor.run("INSERT INTO item_purchases (id, item_id, bought_on, paid_minor, source, receipt_item_id, created_at, updated_at) VALUES ('p', 'i', '2026-12-01', 6000, 'receipt', ?, ?, ?)", [line?.id ?? '', STAMP, STAMP]);

      const read = async () => [await db.executor.getAll<object>('SELECT * FROM receipt_items'), await db.executor.getAll<object>('SELECT * FROM item_purchases')] as const;
      const [lines, purchases] = await read();
      await migrate(db.executor);
      expect(await read()).toEqual([lines.map((row) => ({ ...row, discount_minor: null })), purchases.map((row) => ({ ...row, price_checked: 0 }))]);

      await expect(db.executor.run('UPDATE receipt_items SET discount_minor = 0')).rejects.toThrow();
      await expect(db.executor.run('UPDATE item_purchases SET price_checked = 2')).rejects.toThrow();
      expect(await db.executor.getAll('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
      expect(await db.executor.getAll('PRAGMA foreign_key_check')).toEqual([]);
    } finally {
      db.close();
    }
  });
});
