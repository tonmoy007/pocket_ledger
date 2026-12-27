import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createExportRepository } from '@/db/repositories/export-repository';
import { createHabitRepository } from '@/db/repositories/habit-repository';
import { createInsightRepository } from '@/db/repositories/insight-repository';
import { createLimitRepository } from '@/db/repositories/limit-repository';
import { createLineCategoryRepository } from '@/db/repositories/line-category-repository';
import { createLoopRepository } from '@/db/repositories/loop-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import { categoryRows } from '@/domain/insights/spending-memory';
import type { HabitRule } from '@/domain/habit/rules';
import { ALL_TRANSACTIONS } from '@/domain/transaction/transaction-query';
import { categoryEdit } from '@/domain/transaction/transaction-edit';
import { createAskService } from '@/services/ask-service';
import { createCategoryService } from '@/services/category-service';
import { createDashboardService } from '@/services/dashboard-service';
import { createEntryCategoryService, type EntryCategoryService } from '@/services/entry-category-service';
import { createReportService } from '@/services/report-service';
import { createTransactionService } from '@/services/transaction-service';

import { insertEntry, insertLink, insertReceipt, MAIN, random, randomReceipt, STAMP } from '../helpers/item-categories';
import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const NOW = new Date('2026-12-15T06:00:00.000Z');
const RANGE = { from: '2026-12-01', to: '2026-12-31' };

describe('one entry, counted by its items (D-270)', () => {
  let db: TestDatabase;
  let service: EntryCategoryService;
  let ids = 0;
  let tick = 0;
  const newId = () => `new-${++ids}`;
  const clock = () => new Date(NOW.getTime() + 1000 * tick++);
  const detail = async (id = 'e') => {
    const found = await createTransactionRepository(db.executor).findDetail(id);
    if (found === null) throw new Error('missing');
    return found;
  };
  const parts = async (id = 'e') => Object.fromEntries((await detail(id)).categoryParts.map((part) => [part.categoryId, part.amountMinor]));
  const reports = () => createReportService(db.executor, () => NOW).load({ period: 'month', anchor: null, weekStart: 0 });
  const reported = async () => Object.fromEntries((await reports()).categories.expense.top.map((row) => [row.categoryId, row.totalMinor]));

  /** Rice 600, soap 300 and an unsure 100, under Groceries. */
  const saveMixed = async () => {
    await insertReceipt(db.executor, 'r', {
      total: 100_000,
      tax: null,
      discount: null,
      rounding: null,
      lines: [
        { total: 60_000, category: MAIN, band: 'sure' },
        { total: 30_000, category: 'cat_household', band: 'sure' },
        { total: 10_000, category: 'cat_food', band: 'unsure' },
      ],
    });
    await insertEntry(db.executor, 'e', 100_000);
    await insertLink(db.executor, 'l', 'e', 'r');
  };

  beforeEach(async () => {
    ids = 0;
    tick = 0;
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor);
    service = createEntryCategoryService({ db: db.executor, newId, clock });
  });

  afterEach(() => db.close());

  it('every screen says the same for each category, and together they are the money spent', async () => {
    const pick = random(270);
    await db.executor.transaction(async (tx) => {
      for (let index = 0; index < 150; index += 1) {
        const receipt = randomReceipt(pick);
        await insertReceipt(tx, `r${index}`, receipt);
        await insertEntry(tx, `e${index}`, Math.max(1, receipt.total));
        await insertLink(tx, `l${index}`, `e${index}`, `r${index}`);
        await insertEntry(tx, `p${index}`, 1 + pick(50_000), pick(2) === 0 ? 'cat_food' : 'cat_household');
      }
    });
    await db.executor.run("UPDATE transactions SET one_category = 1 WHERE id IN ('e3', 'e7')");
    await db.executor.run("UPDATE transactions SET deleted_at = ? WHERE id IN ('e5', 'p5')", [STAMP]);

    const transactions = createTransactionRepository(db.executor);
    const report = await reports();
    const home = await createDashboardService(db.executor, () => NOW).load({ period: 'month', openingBalance: null, weekStart: 0 });
    const exported = await createExportRepository(db.executor).listTransactions(RANGE);
    const memory = categoryRows(await createInsightRepository(db.executor).expensesBetween(RANGE.from, RANGE.to));
    const habit = createHabitRepository(db.executor);
    const { totalMinor: spent } = report.categories.expense;
    expect(spent).toBe((await db.executor.getFirst<{ n: number }>('SELECT SUM(amount_minor) AS n FROM transactions WHERE deleted_at IS NULL'))?.n);
    expect(home.categories.totalMinor).toBe(spent);
    expect(report.categories.expense.top.length).toBe(4);

    for (const { categoryId, totalMinor } of report.categories.expense.top) {
      const id = categoryId ?? '';
      const query = { ...ALL_TRANSACTIONS, categoryId: id, ...RANGE };
      const listed: number[] = [];
      let cursor = null;
      do {
        const page = await transactions.listPage(query, cursor, 100);
        listed.push(...page.items.map((item) => item.partMinor));
        cursor = page.nextCursor;
      } while (cursor !== null);
      await habit.insertPot({ id: `pot-${id}`, name: id, kind: 'custom' }, STAMP);
      await habit.insertLink({ id: `pl-${id}`, potId: `pot-${id}`, categoryId: id, recurringId: null }, STAMP);
      const rule = { startsOn: RANGE.from, endsOn: RANGE.to, categoryId: id, merchantKey: null } as unknown as HabitRule;
      const asked = await createAskService(db.executor, () => NOW).run({ intent: 'category_spending', range: RANGE, categoryId: id }, false);
      const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
      expect({
        list: sum(listed),
        listCount: listed.length,
        summary: (await transactions.summarize(query)).expenseMinor,
        limit: await createLimitRepository(db.executor).spent({ scope: 'category', targetId: id }, RANGE.from, RANGE.to),
        pot: (await habit.potSpending(RANGE.from, RANGE.to)).get(`pot-${id}`),
        rule: sum((await createLoopRepository(db.executor).ruleSpends(rule)).map((row) => row.amountMinor)),
        ask: asked.status === 'answer' && asked.result.kind === 'total' ? asked.result.figure.totalMinor : null,
        insights: sum(memory.filter((row) => row.categoryId === id).map((row) => row.amountMinor)),
        csv: sum(exported.flatMap((row) => (row.parts.length === 0 ? [{ category: row.category, amountMinor: row.amountMinor }] : row.parts)).filter((part) => part.category.id === id).map((part) => part.amountMinor)),
        home: home.categories.top.find((row) => row.categoryId === id)?.totalMinor,
      }).toEqual({
        list: totalMinor,
        listCount: (await transactions.summarize(query)).count,
        summary: totalMinor,
        limit: totalMinor,
        pot: totalMinor,
        rule: totalMinor,
        ask: totalMinor,
        insights: totalMinor,
        csv: totalMinor,
        home: totalMinor,
      });
    }
    const groupOf = await createLineCategoryRepository(db.executor).categoryGroups();
    for (const group of report.groups) {
      const inside = report.categories.expense.top.filter((row) => groupOf.get(row.categoryId ?? '') === group.groupId);
      expect(group.totalMinor).toBe(inside.reduce((total, row) => total + row.totalMinor, 0));
      expect(await createLimitRepository(db.executor).spent({ scope: 'group', targetId: group.groupId ?? '' }, RANGE.from, RANGE.to)).toBe(group.totalMinor);
    }
  });

  it('lists a mixed receipt once, with its other categories and the part that counts under a filter', async () => {
    await saveMixed();
    const transactions = createTransactionRepository(db.executor);
    expect((await transactions.listPage(ALL_TRANSACTIONS, null, 10)).items).toMatchObject([{ id: 'e', amountMinor: 100_000, partMinor: 100_000, otherCategoryCount: 1 }]);
    expect((await transactions.listPage({ ...ALL_TRANSACTIONS, categoryId: 'cat_household' }, null, 10)).items).toMatchObject([{ id: 'e', amountMinor: 100_000, partMinor: 30_000 }]);
    expect((await transactions.listPage({ ...ALL_TRANSACTIONS, categoryId: 'cat_food' }, null, 10)).items).toEqual([]);
  });

  it('files an item under another category after saving, and reports follow at once', async () => {
    await saveMixed();
    expect(await reported()).toEqual({ [MAIN]: 70_000, cat_household: 30_000 });
    // The unsure line, confirmed; then the soap, moved.
    await service.setLine('r-2', 'cat_food');
    expect(await parts()).toEqual({ [MAIN]: 60_000, cat_household: 30_000, cat_food: 10_000 });
    expect(await reported()).toEqual({ [MAIN]: 60_000, cat_household: 30_000, cat_food: 10_000 });
    await service.setLine('r-1', 'cat_food');
    expect(await reported()).toEqual({ [MAIN]: 60_000, cat_food: 40_000 });
    expect((await detail()).amountMinor).toBe(100_000);

    await expect(service.setLine('gone', 'cat_food')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.setLine('r-1', 'cat_salary')).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
    await expect(service.setLine('r-1', 'cat_untracked')).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
  });

  it('counts all of it as one category, and by items again', async () => {
    await saveMixed();
    await service.setOneCategory('e', (await detail()).updatedAt, true);
    expect(await detail()).toMatchObject({ oneCategory: true, categoryParts: [], otherCategoryCount: 0 });
    expect(await reported()).toEqual({ [MAIN]: 100_000 });
    await expect(service.setOneCategory('e', STAMP, false)).rejects.toMatchObject({ code: 'CHANGED_ELSEWHERE' });
    await service.setOneCategory('e', (await detail()).updatedAt, false);
    expect(await reported()).toEqual({ [MAIN]: 70_000, cat_household: 30_000 });
  });

  it("moves the entry's own part with its category, leaves the others, and undoes both", async () => {
    await saveMixed();
    const transactions = createTransactionService({ db: db.executor, newId, clock });
    const entry = await detail();
    const result = await transactions.update(categoryEdit({ ...entry, receipts: [] }, 'cat_food'));
    if (result.status !== 'updated') throw new Error('not updated');
    expect(await parts()).toEqual({ cat_food: 70_000, cat_household: 30_000 });
    await transactions.undo(result.undoId);
    expect(await parts()).toEqual({ [MAIN]: 70_000, cat_household: 30_000 });
  });

  it('merging a category takes its items along, and undo brings them back', async () => {
    await saveMixed();
    const categories = createCategoryService({ db: db.executor, newId, clock });
    const from = (await createCategoryRepository(db.executor).listManaged()).find((category) => category.id === 'cat_household');
    const result = await categories.merge('cat_household', 'cat_food', from?.updatedAt ?? '');
    if (!('undoId' in result)) throw new Error('not merged');
    expect(await parts()).toEqual({ [MAIN]: 70_000, cat_food: 30_000 });
    await categories.undo(result.undoId);
    expect(await parts()).toEqual({ [MAIN]: 70_000, cat_household: 30_000 });
  });
});
