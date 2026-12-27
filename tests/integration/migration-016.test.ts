import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import type { SqlExecutor } from '@/db/sql-executor';
import { categoryPartsOf } from '@/domain/lines/category-parts';

import { CATEGORIES, insertEntry, insertLink, insertReceipt, MAIN, random, randomReceipt, STAMP, type Line, type Receipt } from '../helpers/item-categories';
import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

async function allParts(db: SqlExecutor, table: 'entry_categories' | 'category_spending' = 'entry_categories'): Promise<Record<string, Record<string, number>>> {
  const result: Record<string, Record<string, number>> = {};
  for (const row of await db.getAll<{ e: string; c: string; v: number }>(
    `SELECT transaction_id AS e, category_id AS c, amount_minor AS v FROM ${table} ORDER BY 1, 2`,
  )) {
    result[row.e] = { ...result[row.e], [row.c]: row.v };
  }
  return result;
}

/** What every screen reads: the parts, or the whole entry without any. */
const counted = (db: SqlExecutor) => allParts(db, 'category_spending');

const line = (total: number, category: string | null, band: Line['band'] = 'sure'): Line => ({ total, category, band });
const plain = { tax: null, discount: null, rounding: null };

describe('migration 016 (item categories, D-270)', () => {
  let db: TestDatabase;
  const parts = async (id = 'e') => (await allParts(db.executor))[id] ?? null;
  const run = (sql: string) => db.executor.run(sql);

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor);
  });

  afterEach(() => db.close());

  const save = async (receipt: Receipt, amount = receipt.total, linkAmount: number | null = null) => {
    await insertReceipt(db.executor, 'r', receipt);
    await insertEntry(db.executor, 'e', amount);
    await insertLink(db.executor, 'l', 'e', 'r', linkAmount);
  };

  it('shares a discount by size', async () => {
    await save({ ...plain, total: 90_000, discount: 10_000, lines: [line(60_000, MAIN), line(40_000, 'cat_household')] });
    expect(await parts()).toEqual({ [MAIN]: 54_000, cat_household: 36_000 });
  });

  it('adds VAT only when the total was made with it', async () => {
    const lines = [line(60_000, MAIN), line(40_000, 'cat_household')];
    await save({ ...plain, tax: 5_000, total: 105_000, lines });
    expect(await parts()).toEqual({ [MAIN]: 63_000, cat_household: 42_000 });
    await run("UPDATE receipts SET total_minor = 100000 WHERE id = 'r'");
    await run("UPDATE transactions SET amount_minor = 100000 WHERE id = 'e'");
    expect(await parts()).toEqual({ [MAIN]: 60_000, cat_household: 40_000 });
  });

  it('counts money no line explains under the entry category', async () => {
    await save({ ...plain, total: 100_000, lines: [line(30_000, 'cat_household')] });
    expect(await parts()).toEqual({ [MAIN]: 70_000, cat_household: 30_000 });
  });

  it('counts lines without a category, or still to check, under the entry category', async () => {
    await save({ ...plain, total: 60_000, lines: [line(10_000, null, null), line(20_000, 'cat_food', 'unsure'), line(30_000, 'cat_household')] });
    expect(await parts()).toEqual({ [MAIN]: 30_000, cat_household: 30_000 });
    await run("UPDATE receipt_items SET category_band = 'sure' WHERE id = 'r-1'");
    expect(await parts()).toEqual({ [MAIN]: 10_000, cat_food: 20_000, cat_household: 30_000 });
  });

  it('leaves the entry whole when the lines make no sense, when asked to, and without a usable receipt', async () => {
    // One price read ten times too large.
    await save({ ...plain, total: 10_000, lines: [line(50_000, 'cat_household'), line(5_000, MAIN)] });
    expect(await parts()).toBeNull();
    await run("UPDATE receipt_items SET total_minor = 5000 WHERE id = 'r-0'");
    expect(await parts()).toEqual({ [MAIN]: 5_000, cat_household: 5_000 });
    await run("UPDATE transactions SET one_category = 1 WHERE id = 'e'");
    expect(await parts()).toBeNull();
    await run("UPDATE transactions SET one_category = 0 WHERE id = 'e'");
    expect(await parts()).not.toBeNull();
    await run("UPDATE transaction_receipts SET deleted_at = 'x' WHERE id = 'l'");
    expect(await parts()).toBeNull();
    await run("UPDATE transaction_receipts SET deleted_at = NULL WHERE id = 'l'");
    expect(await parts()).not.toBeNull();
    await run("UPDATE receipts SET deleted_at = 'x' WHERE id = 'r'");
    expect(await parts()).toBeNull();
  });

  it('counts a receipt held by two entries under each entry category, and by items again when one lets go', async () => {
    await save({ ...plain, total: 10_000, lines: [line(6_000, MAIN), line(4_000, 'cat_household')] }, 6_000, 6_000);
    expect(await parts()).toEqual({ [MAIN]: 3_600, cat_household: 2_400 });
    await insertEntry(db.executor, 'e2', 4_000, 'cat_household');
    await insertLink(db.executor, 'l2', 'e2', 'r', 4_000);
    expect(await allParts(db.executor)).toEqual({});
    await run("DELETE FROM transaction_receipts WHERE id = 'l2'");
    expect(await parts()).toEqual({ [MAIN]: 3_600, cat_household: 2_400 });
  });

  it('adds up the receipts of one entry, and gives up when they come to more than was paid', async () => {
    await save({ ...plain, total: 10_000, lines: [line(10_000, 'cat_household')] }, 30_000);
    await insertReceipt(db.executor, 'r2', { ...plain, total: 15_000, lines: [line(5_000, 'cat_household'), line(10_000, 'cat_food')] });
    await insertLink(db.executor, 'l2', 'e', 'r2');
    expect(await parts()).toEqual({ [MAIN]: 5_000, cat_food: 10_000, cat_household: 15_000 });
    await run("UPDATE transactions SET amount_minor = 24000 WHERE id = 'e'");
    expect(await parts()).toBeNull();
  });

  it('shares only what was paid when one receipt says more', async () => {
    await save({ ...plain, total: 10_050, lines: [line(5_025, 'cat_household'), line(5_025, MAIN)] }, 10_000);
    expect(await parts()).toEqual({ [MAIN]: 5_000, cat_household: 5_000 });
  });

  it('counts very large amounts whole instead of overflowing', async () => {
    await save({ ...plain, total: 99_999_999_999, lines: [line(50_000_000_000, 'cat_household'), line(49_999_999_999, MAIN)] });
    expect(await parts()).toBeNull();
  });

  it('agrees with the preview shown before saving (categoryPartsOf) on random receipts, also for receipts saved before it', async () => {
    const old = createTestDatabase();
    try {
      await configureConnection(old.executor);
      await migrate(old.executor, MIGRATIONS.slice(0, 15));
      const pick = random(20261227);
      const expected: Record<string, Record<string, number>> = {};
      const saved: { id: string; amount: number; receipt: Receipt }[] = [];
      for (let index = 0; index < 1_500; index += 1) {
        const receipt = randomReceipt(pick);
        const amount = Math.max(1, receipt.total + (pick(5) === 0 ? pick(2_000) - 1_000 : 0));
        const id = `e-${String(index).padStart(4, '0')}`;
        saved.push({ id, amount, receipt });
        const sorted = categoryPartsOf(amount, MAIN, {
          lines: receipt.lines.map((item) => ({ categoryId: item.category, band: item.band, totalMinor: item.total })),
          taxMinor: receipt.tax,
          discountMinor: receipt.discount,
          roundingMinor: receipt.rounding,
          totalMinor: receipt.total,
        });
        expect(sorted.reduce((sum, part) => sum + part.amountMinor, 0)).toBe(amount);
        expected[id] = Object.fromEntries(sorted.map((part) => [part.categoryId, part.amountMinor] as const).sort(([x], [y]) => (x < y ? -1 : 1)));
      }
      for (const [target, seeded] of [[db.executor, true], [old.executor, false]] as const) {
        await target.transaction(async (tx) => {
          if (!seeded) {
            for (const category of CATEGORIES) {
              await tx.run(`INSERT INTO categories (id, name, icon, color, type, created_at, updated_at) VALUES (?, ?, 'x', '#000000', 'expense', ?, ?)`, [category, category, STAMP, STAMP]);
            }
          }
          for (const { id, amount, receipt } of saved) {
            await insertReceipt(tx, `r${id}`, receipt);
            await insertEntry(tx, id, amount);
            await insertLink(tx, `l${id}`, id, `r${id}`);
          }
        });
      }
      expect(await counted(db.executor)).toEqual(expected);
      expect(Object.values(expected).filter((parts) => Object.keys(parts).length > 1).length).toBeGreaterThan(1_000);

      const entries = await old.executor.getAll('SELECT * FROM transactions ORDER BY id');
      await migrate(old.executor);
      expect(await counted(old.executor)).toEqual(expected);
      // The entries themselves are as they were, but for the new switch.
      expect(await old.executor.getAll('SELECT * FROM transactions ORDER BY id')).toEqual(entries.map((row) => ({ ...(row as object), one_category: 0 })));
      expect(await old.executor.getAll('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
      expect(await old.executor.getAll('PRAGMA foreign_key_check')).toEqual([]);
    } finally {
      old.close();
    }
  });

  it('the view gives every entry once per category, adding up to its amount', async () => {
    await save({ ...plain, total: 10_000, lines: [line(6_000, MAIN), line(4_000, 'cat_household')] });
    await insertEntry(db.executor, 'plain', 700, 'cat_food');
    expect(await db.executor.getAll('SELECT transaction_id AS id, category_id AS c, amount_minor AS v FROM category_spending ORDER BY 1, 2')).toEqual([
      { id: 'e', c: MAIN, v: 6_000 },
      { id: 'e', c: 'cat_household', v: 4_000 },
      { id: 'plain', c: 'cat_food', v: 700 },
    ]);
  });
});
