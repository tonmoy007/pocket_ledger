import { configureConnection } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import { LEDGER_VERSION_TABLES_005 } from '@/db/migrations/005-safe-ledger';
import { seedDefaultCategories } from '@/db/seed';
import type { SqlExecutor } from '@/db/sql-executor';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const NOW = '2026-12-10T06:00:00.000Z';
const LATEST = MIGRATIONS.length;

/** Rows a ledger of any shipped version can hold, written with only the columns that version had. */
async function addRows(db: SqlExecutor, version: number): Promise<void> {
  await db.run(
    `INSERT INTO categories (id, name, icon, color, type, is_default, created_at, updated_at)
     VALUES ('cat_housing', 'Housing', 'home', '#000000', 'expense', 1, ?, ?),
            ('cat_food', 'Food', 'food', '#000000', 'expense', 1, ?, ?),
            ('custom', 'Rent at home', 'home', '#000000', 'expense', 0, ?, ?)`,
    [NOW, NOW, NOW, NOW, NOW, NOW],
  );
  await db.run(
    `INSERT INTO receipts (id, total_minor, ocr_status, created_at, updated_at) VALUES ('r1', 5000, 'completed', ?, ?)`,
    [NOW, NOW],
  );
  // Inserted out of id order, so rowid order differs from id order.
  const rows: [string, string, string | null][] = [
    ['t-c', 'manual', null],
    ['t-a', 'receipt', 'r1'],
    ['t-b', 'voice', null],
  ];
  for (const [id, source, receiptId] of rows) {
    await db.run(
      `INSERT INTO transactions (id, type, amount_minor, category_id, merchant, transaction_date, source, receipt_id, created_at, updated_at, deleted_at)
       VALUES (?, 'expense', 900000000000001, 'cat_food', 'Agora', '2026-12-08', ?, ?, ?, ?, ?)`,
      [id, source, receiptId, NOW, NOW, id === 't-b' ? NOW : null],
    );
  }
  if (version >= 2) {
    await db.run("UPDATE transactions SET merchant_key = 'agora'");
  }
  for (const [id, entity] of [
    ['log-2', 't-c'],
    ['log-1', 't-a'],
    ['log-3', 'cat_food'],
  ] as const) {
    await db.run(
      `INSERT INTO action_logs (id, entity_type, entity_id, action_type, previous_data, new_data, created_at, undone_at)
       VALUES (?, ?, ?, 'update', '{"a":1}', '{"a":2}', ?, NULL)`,
      [id, entity === 'cat_food' ? 'category' : 'transaction', entity, NOW],
    );
  }
}

async function snapshot(db: SqlExecutor) {
  return {
    transactions: await db.getAll(
      `SELECT rowid AS row_id, id, type, amount_minor, currency, category_id, merchant, description, notes,
              transaction_date, source, receipt_id, created_at, updated_at, deleted_at
         FROM transactions ORDER BY rowid`,
    ),
    logs: await db.getAll(
      `SELECT rowid AS row_id, id, entity_type, entity_id, action_type, previous_data, new_data, created_at, undone_at
         FROM action_logs ORDER BY rowid`,
    ),
  };
}

describe('migration 005 (safe ledger)', () => {
  let db: TestDatabase;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
  });

  afterEach(() => db.close());

  it.each([1, 2, 3, 4])('upgrades a version %i ledger with data and keeps every row in rowid order', async (version) => {
    await migrate(db.executor, MIGRATIONS.slice(0, version));
    await addRows(db.executor, version);
    const before = await snapshot(db.executor);

    const result = await migrate(db.executor);

    expect(result.toVersion).toBe(LATEST);
    expect(await snapshot(db.executor)).toEqual(before);
    expect(await db.executor.getAll('PRAGMA foreign_key_check')).toEqual([]);
    expect(await db.executor.getAll('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    expect(await db.executor.getAll('SELECT DISTINCT sphere FROM transactions')).toEqual([{ sphere: 'household' }]);
    expect(await db.executor.getAll('SELECT DISTINCT group_id FROM action_logs')).toEqual([{ group_id: null }]);
    expect(await db.executor.getAll('SELECT id, spend_class FROM categories ORDER BY id')).toEqual([
      { id: 'cat_food', spend_class: 'neutral' },
      { id: 'cat_housing', spend_class: 'essential' },
      { id: 'custom', spend_class: 'neutral' },
    ]);
  });

  it('accepts every planned source and still ties receipts to the receipt source', async () => {
    await migrate(db.executor);
    await seedDefaultCategories(db.executor, () => new Date(NOW));
    for (const source of ['manual', 'voice', 'reconcile', 'recurring', 'paste']) {
      await db.executor.run(
        `INSERT INTO transactions (id, type, amount_minor, transaction_date, source, created_at, updated_at)
         VALUES (?, 'expense', 100, '2026-12-10', ?, ?, ?)`,
        [`t-${source}`, source, NOW, NOW],
      );
    }
    await expect(
      db.executor.run(
        `INSERT INTO transactions (id, type, amount_minor, transaction_date, source, created_at, updated_at)
         VALUES ('bad', 'expense', 100, '2026-12-10', 'sms', ?, ?)`,
        [NOW, NOW],
      ),
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.executor.run(
        `INSERT INTO transactions (id, type, amount_minor, transaction_date, source, created_at, updated_at)
         VALUES ('bad', 'expense', 100, '2026-12-10', 'receipt', ?, ?)`,
        [NOW, NOW],
      ),
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.executor.run(
        `INSERT INTO transactions (id, type, amount_minor, transaction_date, source, created_at, updated_at, sphere)
         VALUES ('bad', 'expense', 100, '2026-12-10', 'manual', ?, ?, 'office')`,
        [NOW, NOW],
      ),
    ).rejects.toThrow(/CHECK/);
  });

  it('lets action logs name any entity type and rejects a bad spend class', async () => {
    await migrate(db.executor);
    await db.executor.run(
      `INSERT INTO action_logs (id, entity_type, entity_id, action_type, created_at, group_id)
       VALUES ('l1', 'balance_snapshot', 'b1', 'create', ?, 'g1')`,
      [NOW],
    );
    await seedDefaultCategories(db.executor, () => new Date(NOW));
    await expect(db.executor.run("UPDATE categories SET spend_class = 'luxury' WHERE id = 'cat_food'")).rejects.toThrow(
      /CHECK/,
    );
  });

  it('seeds the D-52 essentials on a fresh install', async () => {
    await migrate(db.executor);
    await seedDefaultCategories(db.executor, () => new Date(NOW));
    const essentials = await db.executor.getAll<{ id: string }>(
      "SELECT id FROM categories WHERE spend_class = 'essential' ORDER BY id",
    );
    expect(essentials.map((row) => row.id)).toEqual([
      'cat_education',
      'cat_family',
      'cat_healthcare',
      'cat_housing',
      'cat_utilities',
    ]);
  });

  describe('ledger_version (D-53)', () => {
    const version = async () =>
      (await db.executor.getFirst<{ v: number }>('SELECT ledger_version AS v FROM ledger_state'))?.v;

    beforeEach(async () => {
      await migrate(db.executor);
      await seedDefaultCategories(db.executor, () => new Date(NOW));
    });

    it.each(LEDGER_VERSION_TABLES_005)('is bumped by an insert, update and delete on %s', async (table) => {
      const triggers = await db.executor.getAll<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ? AND name LIKE 'trg\\_%\\_ledger\\_%' ESCAPE '\\' ORDER BY name",
        [table],
      );
      expect(triggers.map((row) => row.name)).toEqual([
        `trg_${table}_ledger_delete`,
        `trg_${table}_ledger_insert`,
        `trg_${table}_ledger_update`,
      ]);
    });

    it('moves with each write in the same transaction and rolls back with it', async () => {
      const start = await version();
      await db.executor.run(
        `INSERT INTO transactions (id, type, amount_minor, transaction_date, source, created_at, updated_at)
         VALUES ('t1', 'expense', 100, '2026-12-10', 'manual', ?, ?)`,
        [NOW, NOW],
      );
      expect(await version()).toBe((start ?? 0) + 1);
      await db.executor.run("UPDATE transactions SET amount_minor = 200 WHERE id = 't1'");
      expect(await version()).toBe((start ?? 0) + 2);

      await expect(
        db.executor.transaction(async (tx) => {
          await tx.run("DELETE FROM transactions WHERE id = 't1'");
          throw new Error('abort');
        }),
      ).rejects.toThrow('abort');
      expect(await version()).toBe((start ?? 0) + 2);

      // Reads and undo-log writes alone do not move it.
      await db.executor.getAll('SELECT * FROM transactions');
      await db.executor.run(
        `INSERT INTO action_logs (id, entity_type, entity_id, action_type, created_at) VALUES ('l', 'transaction', 't1', 'update', ?)`,
        [NOW],
      );
      expect(await version()).toBe((start ?? 0) + 2);
    });
  });
});
