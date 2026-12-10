import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import { createCategoryService } from '@/services/category-service';

import { createTestDatabase } from '../helpers/node-sqlite-executor';

const STAMP = '2026-12-01T00:00:00.000Z';

describe('migration 007 (recurring bills)', () => {
  it('upgrades a version 6 ledger, keeping bills, with the new columns at their defaults', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await migrate(db.executor, MIGRATIONS.slice(0, 6));
      await db.executor.run(
        `INSERT INTO recurring_expenses (id, name, amount_minor, frequency, start_date, next_due_date, origin, created_at, updated_at)
         VALUES ('r1', 'Rent', 1800000, 'monthly', '2026-12-05', '2026-12-05', 'manual', ?, ?)`,
        [STAMP, STAMP],
      );
      const result = await migrate(db.executor, MIGRATIONS.slice(0, 7));
      expect(result.applied).toEqual([7]);
      expect(await db.executor.getFirst('SELECT is_variable, remind_days_before, ended_at FROM recurring_expenses')).toEqual({
        is_variable: 0,
        remind_days_before: 3,
        ended_at: null,
      });
      expect(await db.executor.getAll('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    } finally {
      db.close();
    }
  });

  it('keeps one row per bill and date, one due date per entry, and paid rows with their entry', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await initializeSchema(db.executor, () => new Date(STAMP));
      await db.executor.run(
        `INSERT INTO recurring_expenses (id, name, amount_minor, frequency, start_date, next_due_date, origin, created_at, updated_at)
         VALUES ('r1', 'Rent', 1800000, 'monthly', '2026-12-05', '2026-12-05', 'manual', ?, ?)`,
        [STAMP, STAMP],
      );
      await db.executor.run(
        `INSERT INTO transactions (id, type, amount_minor, transaction_date, source, created_at, updated_at)
         VALUES ('t1', 'expense', 100, '2026-12-05', 'recurring', ?, ?)`,
        [STAMP, STAMP],
      );
      const insert = (id: string, date: string, state: string, tx: string | null) =>
        db.executor.run(
          `INSERT INTO recurring_occurrences (id, recurring_id, due_date, state, transaction_id, created_at, updated_at)
           VALUES (?, 'r1', ?, ?, ?, ?, ?)`,
          [id, date, state, tx, STAMP, STAMP],
        );
      await insert('o1', '2026-12-05', 'paid', 't1');
      await expect(insert('o2', '2026-12-05', 'open', null)).rejects.toThrow();
      await expect(insert('o3', '2027-01-05', 'paid', 't1')).rejects.toThrow();
      await expect(insert('o4', '2027-01-05', 'paid', null)).rejects.toThrow();
      await expect(insert('o5', '2027-01-05', 'open', 't1')).rejects.toThrow();
      await expect(insert('o6', '2027-01-05', 'waiting', null)).rejects.toThrow();
      await expect(
        db.executor.run("UPDATE recurring_expenses SET remind_days_before = 15 WHERE id = 'r1'"),
      ).rejects.toThrow();

      const before = (await db.executor.getFirst<{ v: number }>('SELECT ledger_version AS v FROM ledger_state'))?.v ?? 0;
      await insert('o7', '2027-01-05', 'open', null);
      expect((await db.executor.getFirst<{ v: number }>('SELECT ledger_version AS v FROM ledger_state'))?.v).toBe(before + 1);
    } finally {
      db.close();
    }
  });

  it('lets the user set any category essential, everyday or optional (D-52)', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await initializeSchema(db.executor, () => new Date(STAMP));
      const service = createCategoryService({ db: db.executor, newId: () => 'x', clock: () => new Date(STAMP) });
      const food = (await service.listManaged()).find((category) => category.id === 'cat_food');
      const housing = (await service.listManaged()).find((category) => category.id === 'cat_housing');
      expect([food?.spendClass, housing?.spendClass]).toEqual(['neutral', 'essential']);
      await service.setSpendClass('cat_food', 'discretionary');
      const after = (await service.listManaged()).find((category) => category.id === 'cat_food');
      expect(after?.spendClass).toBe('discretionary');
      expect(after?.updatedAt).toBe(food?.updatedAt);
      await expect(service.setSpendClass('cat_food', 'luxury' as never)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      await expect(service.setSpendClass('missing', 'essential')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    } finally {
      db.close();
    }
  });
});
