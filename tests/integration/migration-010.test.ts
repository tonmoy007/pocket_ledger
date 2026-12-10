import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import { DEFAULT_CATEGORIES } from '@/domain/category/default-categories';
import { DEFAULT_GROUPS } from '@/domain/category/groups';

import { createTestDatabase } from '../helpers/node-sqlite-executor';

const STAMP = '2026-12-01T00:00:00.000Z';

describe('migration 010 (line categories, groups and limits)', () => {
  it('upgrades a version 9 ledger: every category gets its group, custom ones by type', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await migrate(db.executor, MIGRATIONS.slice(0, 9));
      await db.executor.run(
        `INSERT INTO categories (id, name, icon, color, type, is_default, created_at, updated_at) VALUES
          ('cat_food', 'Food', 'x', '#000000', 'expense', 1, ?, ?),
          ('cat_salary', 'Salary', 'x', '#000000', 'income', 1, ?, ?),
          ('gym', 'Gym', 'x', '#000000', 'expense', 0, ?, ?),
          ('tips', 'Tips', 'x', '#000000', 'income', 0, ?, ?),
          ('mixed', 'Mixed', 'x', '#000000', 'both', 0, ?, ?)`,
        Array(10).fill(STAMP),
      );
      await db.executor.run(`INSERT INTO receipts (id, total_minor, ocr_status, created_at, updated_at) VALUES ('r1', 5000, 'completed', ?, ?)`, [STAMP, STAMP]);
      await db.executor.run(`INSERT INTO receipt_items (id, receipt_id, line_no, name, total_minor, created_at) VALUES ('i1', 'r1', 0, 'Rice', 5000, ?)`, [STAMP]);

      const result = await migrate(db.executor, MIGRATIONS.slice(0, 10));
      expect(result.applied).toEqual([10]);
      expect(await db.executor.getAll('SELECT id, group_id FROM categories ORDER BY id')).toEqual([
        { id: 'cat_food', group_id: 'grp_food' },
        { id: 'cat_salary', group_id: 'grp_earnings' },
        { id: 'gym', group_id: 'grp_other' },
        { id: 'mixed', group_id: 'grp_other' },
        { id: 'tips', group_id: 'grp_earnings' },
      ]);
      expect((await db.executor.getAll<{ id: string }>('SELECT id FROM category_groups ORDER BY sort_order')).map((row) => row.id)).toEqual(
        DEFAULT_GROUPS.map((group) => group.id),
      );
      expect(await db.executor.getAll('SELECT item_kind, category_source, category_band FROM receipt_items')).toEqual([
        { item_kind: null, category_source: null, category_band: null },
      ]);
      expect(await db.executor.getAll('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
      expect(await db.executor.getAll('PRAGMA foreign_key_check')).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('seeds Household, Personal care and Eating out at the end of the order, in their groups', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await initializeSchema(db.executor, () => new Date(STAMP));
      const rows = await db.executor.getAll<{ id: string; group_id: string }>('SELECT id, group_id FROM categories ORDER BY sort_order, rowid');
      expect(rows.map((row) => row.id)).toEqual(DEFAULT_CATEGORIES.map((category) => category.id));
      expect(rows.slice(-3)).toEqual([
        { id: 'cat_household', group_id: 'grp_home' },
        { id: 'cat_personal_care', group_id: 'grp_health' },
        { id: 'cat_eating_out', group_id: 'grp_move' },
      ]);
    } finally {
      db.close();
    }
  });

  it('allows exactly one target per limit and one live limit per target and period', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await initializeSchema(db.executor, () => new Date(STAMP));
      const insert = (id: string, scope: string, categoryId: string | null, groupId: string | null, period = 'month') =>
        db.executor.run(
          `INSERT INTO budgets (id, scope, category_id, group_id, period, amount_minor, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 100, ?, ?)`,
          [id, scope, categoryId, groupId, period, STAMP, STAMP],
        );
      await insert('b1', 'category', 'cat_food', null);
      await insert('b2', 'category', 'cat_food', null, 'week');
      await insert('b3', 'group', null, 'grp_food');
      await expect(insert('b4', 'category', 'cat_food', null)).rejects.toThrow();
      await expect(insert('b5', 'category', 'cat_food', 'grp_food')).rejects.toThrow();
      await expect(insert('b6', 'group', null, null)).rejects.toThrow();
      await db.executor.run(`UPDATE budgets SET deleted_at = ? WHERE id = 'b1'`, [STAMP]);
      await insert('b7', 'category', 'cat_food', null);

      await db.executor.run(`INSERT INTO budget_alerts (id, budget_id, period_from, level, fired_at) VALUES ('a1', 'b7', '2026-12-01', 'close', ?)`, [STAMP]);
      await expect(
        db.executor.run(`INSERT INTO budget_alerts (id, budget_id, period_from, level, fired_at) VALUES ('a2', 'b7', '2026-12-01', 'close', ?)`, [STAMP]),
      ).rejects.toThrow();
      await expect(
        db.executor.run(`INSERT INTO budget_alerts (id, budget_id, period_from, level, fired_at) VALUES ('a3', 'b7', '2026-12-01', 'warning', ?)`, [STAMP]),
      ).rejects.toThrow();
    } finally {
      db.close();
    }
  });

  it('bumps the ledger version on every new table', async () => {
    const db = createTestDatabase();
    try {
      await configureConnection(db.executor);
      await initializeSchema(db.executor, () => new Date(STAMP));
      const version = async () => (await db.executor.getFirst<{ v: number }>('SELECT ledger_version AS v FROM ledger_state WHERE id = 1'))?.v ?? -1;
      const before = await version();
      await db.executor.run(`INSERT INTO item_aliases (id, alias_key, category_id, created_at, updated_at) VALUES ('x', 'rice', 'cat_groceries', ?, ?)`, [STAMP, STAMP]);
      await db.executor.run(`INSERT INTO merchant_aliases (id, kind, value, merchant, created_at, updated_at) VALUES ('m', 'bin', '123', 'Shop', ?, ?)`, [STAMP, STAMP]);
      await db.executor.run(`UPDATE category_groups SET name = 'Food' WHERE id = 'grp_food'`);
      expect(await version()).toBe(before + 3);
      await expect(
        db.executor.run(`INSERT INTO item_aliases (id, alias_key, category_id, created_at, updated_at) VALUES ('y', 'rice', 'cat_food', ?, ?)`, [STAMP, STAMP]),
      ).rejects.toThrow();
    } finally {
      db.close();
    }
  });
});
