import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import type { CategoryEditInput, ManagedCategory, NewCategoryInput } from '@/domain/category/category';
import { DEFAULT_CATEGORIES, UNTRACKED_CATEGORY_ID } from '@/domain/category/default-categories';
import type { ManualEntryInput } from '@/domain/transaction/manual-entry';
import { createCategoryService, CategoryError, type CategoryService } from '@/services/category-service';
import { createLedgerService } from '@/services/ledger-service';
import { createTransactionService, UndoError, type TransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const START = new Date(2026, 11, 9, 12, 0, 0).getTime();

function newCategory(overrides: Partial<NewCategoryInput> = {}): NewCategoryInput {
  return { id: 'cat-gym', name: 'Gym', icon: 'dumbbell', color: '#2A9D8F', type: 'expense', ...overrides };
}

function entry(id: string, overrides: Partial<ManualEntryInput> = {}): ManualEntryInput {
  return {
    id,
    type: 'expense',
    amountMinor: 10000,
    categoryId: 'cat_food',
    transactionDate: '2026-12-09',
    merchant: null,
    description: null,
    notes: null,
    ...overrides,
  };
}

async function refusal(task: Promise<unknown>): Promise<string> {
  try {
    await task;
  } catch (error) {
    if (error instanceof CategoryError || error instanceof UndoError) return error.code;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('category service', () => {
  let db: TestDatabase;
  let categories: CategoryService;
  let transactions: TransactionService;
  let tick: number;
  let ids: number;

  /** Every call is one second later, so each write gets its own `updated_at`. */
  const clock = () => new Date(START + 1000 * tick++);
  const managed = async (id: string) => {
    const found = (await categories.listManaged()).find((category) => category.id === id);
    if (found === undefined) throw new Error(`missing ${id}`);
    return found;
  };
  /** The edit form for a category as listed, with some fields changed. */
  const editOf = (category: ManagedCategory, overrides: Partial<CategoryEditInput> = {}): CategoryEditInput => ({
    id: category.id,
    name: category.name,
    icon: category.icon,
    color: category.color,
    type: category.type,
    expectedUpdatedAt: category.updatedAt,
    ...overrides,
  });
  const categoryOf = async (transactionId: string) =>
    (await db.executor.getFirst<{ category_id: string | null }>('SELECT category_id FROM transactions WHERE id = ?', [transactionId]))
      ?.category_id;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    tick = 0;
    ids = 0;
    await initializeSchema(db.executor, clock);
    const newId = () => `log-${++ids}`;
    categories = createCategoryService({ db: db.executor, newId, clock });
    transactions = createTransactionService({ db: db.executor, newId, clock });
  });

  afterEach(() => db.close());

  describe('listing and order', () => {
    it('lists defaults in seeded order with usage counts, and new categories at the end', async () => {
      await transactions.addManual(entry('tx-1'));
      await transactions.addManual(entry('tx-2'));
      await categories.create(newCategory());

      const list = await categories.listManaged();
      expect(list.map((category) => category.id)).toEqual([...DEFAULT_CATEGORIES.map((category) => category.id).filter((id) => id !== UNTRACKED_CATEGORY_ID), 'cat-gym']);
      expect(list.find((category) => category.id === 'cat_food')).toMatchObject({ transactionCount: 2, hidden: false, pinned: false });
    });

    it('reorders only the ids given, keeping the slots of the others', async () => {
      await categories.reorder(['cat_salary', 'cat_freelance'].reverse());
      const order = (await categories.listManaged()).map((category) => category.id);
      expect(order.indexOf('cat_freelance')).toBeLessThan(order.indexOf('cat_salary'));
      expect(order.slice(0, 10)).toEqual(DEFAULT_CATEGORIES.slice(0, 10).map((category) => category.id));

      const ledger = createLedgerService(db.executor, clock);
      const income = (await ledger.listCategories()).filter((category) => category.type === 'income').map((category) => category.id);
      expect(income).toEqual(['cat_freelance', 'cat_salary']);
    });

    it('refuses an order with unknown or repeated ids', async () => {
      expect(await refusal(categories.reorder(['cat_food', 'nope']))).toBe('NOT_FOUND');
      expect(await refusal(categories.reorder(['cat_food', 'cat_food']))).toBe('INVALID_INPUT');
    });

    it('pins and unpins', async () => {
      await categories.setPinned('cat_food', true);
      expect((await managed('cat_food')).pinned).toBe(true);
      await categories.setPinned('cat_food', false);
      expect((await managed('cat_food')).pinned).toBe(false);
    });
  });

  describe('create', () => {
    it('saves once for the same id and logs the creation', async () => {
      await expect(categories.create(newCategory())).resolves.toEqual({ status: 'saved', categoryId: 'cat-gym' });
      await expect(categories.create(newCategory())).resolves.toEqual({ status: 'already_saved', categoryId: 'cat-gym' });
      const log = await db.executor.getAll('SELECT * FROM action_logs WHERE entity_type = ?', ['category']);
      expect(log).toHaveLength(1);
    });

    it('trims and collapses spaces in the name', async () => {
      await categories.create(newCategory({ name: '  Gym   fees ' }));
      expect((await managed('cat-gym')).name).toBe('Gym fees');
    });

    it('refuses a name another live category has, whatever the case, but allows a hidden one’s name', async () => {
      expect(await refusal(categories.create(newCategory({ name: 'FOOD' })))).toBe('NAME_TAKEN');
      await categories.create(newCategory());
      await categories.hide('cat-gym', (await managed('cat-gym')).updatedAt);
      await expect(categories.create(newCategory({ id: 'cat-gym-2' }))).resolves.toMatchObject({ status: 'saved' });
    });

    it('refuses an empty or long name, an unknown icon or colour, and extra fields', async () => {
      expect(await refusal(categories.create(newCategory({ name: '   ' })))).toBe('INVALID_INPUT');
      expect(await refusal(categories.create(newCategory({ name: 'x'.repeat(41) })))).toBe('INVALID_INPUT');
      expect(await refusal(categories.create(newCategory({ icon: 'not-an-icon' })))).toBe('INVALID_INPUT');
      expect(await refusal(categories.create(newCategory({ color: 'red' })))).toBe('INVALID_INPUT');
      expect(await refusal(categories.create({ ...newCategory(), isDefault: true }))).toBe('INVALID_INPUT');
    });

    it('makes a category the entry form can use at once', async () => {
      await categories.create(newCategory());
      await expect(transactions.addManual(entry('tx-1', { categoryId: 'cat-gym' }))).resolves.toMatchObject({ status: 'saved' });
    });
  });

  describe('update', () => {
    it('renames a default and undoes the rename', async () => {
      const food = await managed('cat_food');
      const result = await categories.update(editOf(food, { name: 'Eating out' }));
      expect(result.status).toBe('updated');
      expect((await managed('cat_food')).name).toBe('Eating out');
      if (result.status !== 'updated') throw new Error('unreachable');

      await expect(categories.undo(result.undoId)).resolves.toEqual({ categoryId: 'cat_food', undone: 'update' });
      expect((await managed('cat_food')).name).toBe('Food');
      expect(await refusal(categories.undo(result.undoId))).toBe('ALREADY_UNDONE');
    });

    it('writes nothing when nothing changed', async () => {
      const food = await managed('cat_food');
      await expect(categories.update(editOf(food))).resolves.toEqual({ status: 'unchanged' });
    });

    it('refuses a stale edit, a hidden category, and a taken name', async () => {
      const food = await managed('cat_food');
      await categories.update(editOf(food, { name: 'Meals' }));
      expect(await refusal(categories.update(editOf(food, { name: 'Snacks' })))).toBe('CHANGED_ELSEWHERE');

      const fresh = await managed('cat_food');
      expect(await refusal(categories.update(editOf(fresh, { name: 'groceries' })))).toBe('NAME_TAKEN');

      await categories.hide('cat_food', fresh.updatedAt);
      const hidden = await managed('cat_food');
      expect(await refusal(categories.update(editOf(hidden, { name: 'X' })))).toBe('NOT_FOUND');
    });

    it('keeps a default’s own colour, but a new colour must come from the set', async () => {
      const utilities = await managed('cat_utilities');
      await expect(categories.update(editOf(utilities, { name: 'Bills' }))).resolves.toMatchObject({ status: 'updated' });
      const renamed = await managed('cat_utilities');
      expect(await refusal(categories.update(editOf(renamed, { color: '#123456' })))).toBe('INVALID_INPUT');
    });

    it('changes type only when no entry of the dropped type uses it', async () => {
      await transactions.addManual(entry('tx-1', { type: 'income', categoryId: 'cat_other' }));
      const other = await managed('cat_other');
      expect(await refusal(categories.update(editOf(other, { type: 'expense' })))).toBe('TYPE_IN_USE');
      await expect(categories.update(editOf(other, { type: 'income' }))).resolves.toMatchObject({
        status: 'updated',
      });
    });

    it('counts deleted entries too, since undoing their delete would bring them back', async () => {
      await transactions.addManual(entry('tx-1'));
      const detail = await createLedgerService(db.executor, clock).getTransaction('tx-1');
      if (detail === null) throw new Error('missing');
      await transactions.delete('tx-1', detail.updatedAt);
      const food = await managed('cat_food');
      expect(await refusal(categories.update(editOf(food, { type: 'income' })))).toBe('TYPE_IN_USE');
    });
  });

  describe('hide', () => {
    it('removes it from pickers, keeps its entries and totals, and undo brings it back', async () => {
      await transactions.addManual(entry('tx-1', { categoryId: 'cat_shopping' }));
      const shopping = await managed('cat_shopping');
      const { undoId } = await categories.hide('cat_shopping', shopping.updatedAt);

      const ledger = createLedgerService(db.executor, clock);
      expect((await ledger.listCategories()).map((category) => category.id)).not.toContain('cat_shopping');
      expect(await ledger.getTransaction('tx-1')).toMatchObject({ categoryId: 'cat_shopping', categoryName: 'Shopping' });
      expect(await managed('cat_shopping')).toMatchObject({ hidden: true, transactionCount: 1 });
      await expect(transactions.addManual(entry('tx-2', { categoryId: 'cat_shopping' }))).rejects.toMatchObject({
        code: 'CATEGORY_NOT_FOUND',
      });

      await expect(categories.undo(undoId)).resolves.toEqual({ categoryId: 'cat_shopping', undone: 'hide' });
      expect((await managed('cat_shopping')).hidden).toBe(false);
    });

    it('unhides from the hidden list', async () => {
      await categories.hide('cat_family', (await managed('cat_family')).updatedAt);
      await categories.unhide('cat_family');
      expect((await managed('cat_family')).hidden).toBe(false);
      expect(await refusal(categories.unhide('cat_family'))).toBe('NOT_FOUND');
    });

    it('refuses to hide the last category that takes income', async () => {
      await categories.hide('cat_salary', (await managed('cat_salary')).updatedAt);
      await categories.hide('cat_freelance', (await managed('cat_freelance')).updatedAt);
      expect(await refusal(categories.hide('cat_other', (await managed('cat_other')).updatedAt))).toBe('LAST_OF_TYPE');
    });

    it('refuses undo after a later change to the category', async () => {
      const { undoId } = await categories.hide('cat_family', (await managed('cat_family')).updatedAt);
      await categories.unhide('cat_family');
      expect(await refusal(categories.undo(undoId))).toBe('NOT_LATEST');
    });
  });

  describe('merge', () => {
    it('moves every entry, deleted ones too, hides the source, and undo puts them back', async () => {
      await categories.create(newCategory({ id: 'cat-snacks', name: 'Snacks' }));
      await transactions.addManual(entry('tx-1', { categoryId: 'cat-snacks' }));
      await transactions.addManual(entry('tx-2', { categoryId: 'cat-snacks' }));
      await transactions.addManual(entry('tx-3'));
      const ledger = createLedgerService(db.executor, clock);
      const deleted = await ledger.getTransaction('tx-2');
      if (deleted === null) throw new Error('missing');
      await transactions.delete('tx-2', deleted.updatedAt);

      const snacks = await managed('cat-snacks');
      const result = await categories.merge('cat-snacks', 'cat_food', snacks.updatedAt);
      expect(result.movedCount).toBe(2);
      expect(await categoryOf('tx-1')).toBe('cat_food');
      expect(await categoryOf('tx-2')).toBe('cat_food');
      expect(await managed('cat-snacks')).toMatchObject({ hidden: true, transactionCount: 0 });
      expect((await managed('cat_food')).transactionCount).toBe(2);

      await expect(categories.undo(result.undoId)).resolves.toEqual({ categoryId: 'cat-snacks', undone: 'merge' });
      expect(await categoryOf('tx-1')).toBe('cat-snacks');
      expect(await categoryOf('tx-2')).toBe('cat-snacks');
      expect(await categoryOf('tx-3')).toBe('cat_food');
      expect((await managed('cat-snacks')).hidden).toBe(false);
    });

    it('leaves an entry the user moved again after the merge where it is on undo', async () => {
      await categories.create(newCategory({ id: 'cat-snacks', name: 'Snacks' }));
      await transactions.addManual(entry('tx-1', { categoryId: 'cat-snacks' }));
      const result = await categories.merge('cat-snacks', 'cat_food', (await managed('cat-snacks')).updatedAt);

      const ledger = createLedgerService(db.executor, clock);
      const moved = await ledger.getTransaction('tx-1');
      if (moved === null) throw new Error('missing');
      await transactions.update({ ...entry('tx-1', { categoryId: 'cat_groceries' }), expectedUpdatedAt: moved.updatedAt });

      await categories.undo(result.undoId);
      expect(await categoryOf('tx-1')).toBe('cat_groceries');
    });

    it('bumps the moved entries, so an edit opened before the merge is refused instead of undoing it', async () => {
      await categories.create(newCategory({ id: 'cat-snacks', name: 'Snacks' }));
      await transactions.addManual(entry('tx-1', { categoryId: 'cat-snacks' }));
      const before = await createLedgerService(db.executor, clock).getTransaction('tx-1');
      if (before === null) throw new Error('missing');
      await categories.merge('cat-snacks', 'cat_food', (await managed('cat-snacks')).updatedAt);
      await expect(
        transactions.update({ ...entry('tx-1', { categoryId: 'cat-snacks', notes: 'x' }), expectedUpdatedAt: before.updatedAt }),
      ).rejects.toMatchObject({ code: 'CHANGED_ELSEWHERE' });
    });

    it('refuses merging into itself, into a hidden category, or into one of the other type', async () => {
      const food = await managed('cat_food');
      expect(await refusal(categories.merge('cat_food', 'cat_food', food.updatedAt))).toBe('MERGE_INVALID');
      expect(await refusal(categories.merge('cat_food', 'cat_salary', food.updatedAt))).toBe('MERGE_INVALID');
      expect(await refusal(categories.merge('cat_other', 'cat_food', (await managed('cat_other')).updatedAt))).toBe('MERGE_INVALID');
      await categories.hide('cat_family', (await managed('cat_family')).updatedAt);
      expect(await refusal(categories.merge('cat_food', 'cat_family', food.updatedAt))).toBe('MERGE_INVALID');
    });

    it('rolls back every move when the log cannot be written', async () => {
      await categories.create(newCategory({ id: 'cat-snacks', name: 'Snacks' }));
      await transactions.addManual(entry('tx-1', { categoryId: 'cat-snacks' }));
      const failing = createCategoryService({
        db: db.executor,
        newId: () => 'log-1', // already used, so the action log insert fails
        clock,
      });
      await expect(failing.merge('cat-snacks', 'cat_food', (await managed('cat-snacks')).updatedAt)).rejects.toThrow();
      expect(await categoryOf('tx-1')).toBe('cat-snacks');
      expect((await managed('cat-snacks')).hidden).toBe(false);
    });
  });

  describe('undo', () => {
    it('refuses an unknown id, a transaction log, and an unreadable entry', async () => {
      expect(await refusal(categories.undo('nope'))).toBe('NOT_FOUND');
      await transactions.addManual(entry('tx-1'));
      expect(await refusal(categories.undo('log-1'))).toBe('NOT_FOUND');

      const { undoId } = await categories.hide('cat_family', (await managed('cat_family')).updatedAt);
      await db.executor.run("UPDATE action_logs SET new_data = '{oops' WHERE id = ?", [undoId]);
      expect(await refusal(categories.undo(undoId))).toBe('CANNOT_UNDO');
      expect((await managed('cat_family')).hidden).toBe(true);
    });
  });
});

describe('migration 004', () => {
  it('keeps the existing order and adds unpinned rows', async () => {
    const db = createTestDatabase();
    await configureConnection(db.executor);
    await migrate(db.executor, MIGRATIONS.slice(0, 3));
    await db.executor.run(
      `INSERT INTO categories (id, name, icon, color, type, is_default, created_at, updated_at)
       VALUES ('b', 'B', 'cart', '#2A9D8F', 'expense', 0, 'x', 'x'), ('a', 'A', 'cart', '#2A9D8F', 'expense', 0, 'x', 'x')`,
    );
    await migrate(db.executor);
    const rows = await db.executor.getAll<{ id: string; pinned: number }>('SELECT id, pinned FROM categories ORDER BY sort_order');
    expect(rows).toEqual([
      { id: 'b', pinned: 0 },
      { id: 'a', pinned: 0 },
    ]);
    db.close();
  });
});

describe('ledger: ranking categories for the picker', () => {
  it('ranks by live use of that type in the last 90 days, leaving out deleted and future entries', async () => {
    const db = createTestDatabase();
    await configureConnection(db.executor);
    let tick = 0;
    const clock = () => new Date(START + 1000 * tick++);
    await initializeSchema(db.executor, clock);
    let n = 0;
    const transactions = createTransactionService({ db: db.executor, newId: () => `log-${++n}`, clock });
    const ledger = createLedgerService(db.executor, clock);

    await transactions.addManual(entry('t1', { categoryId: 'cat_shopping' }));
    await transactions.addManual(entry('t2', { categoryId: 'cat_shopping', transactionDate: '2026-12-01' }));
    await transactions.addManual(entry('t3', { categoryId: 'cat_healthcare', transactionDate: '2026-12-08' }));
    await transactions.addManual(entry('t4', { categoryId: 'cat_education', transactionDate: '2026-06-01' })); // too old
    await transactions.addManual(entry('t5', { categoryId: 'cat_family', transactionDate: '2026-12-20' })); // future
    await transactions.addManual(entry('t6', { categoryId: 'cat_housing' }));
    const deleted = await ledger.getTransaction('t6');
    if (deleted === null) throw new Error('missing');
    await transactions.delete('t6', deleted.updatedAt);
    await transactions.addManual(entry('t7', { type: 'income', categoryId: 'cat_other' }));

    const expense = (await ledger.rankCategories('expense')).map((category) => category.id);
    expect(expense.slice(0, 3)).toEqual(['cat_shopping', 'cat_healthcare', 'cat_food']);
    expect(expense).toContain('cat_other');
    expect(expense).not.toContain('cat_salary');
    expect(expense.indexOf('cat_education')).toBeGreaterThan(expense.indexOf('cat_food'));

    const income = (await ledger.rankCategories('income')).map((category) => category.id);
    expect(income).toEqual(['cat_other', 'cat_salary', 'cat_freelance']);
    db.close();
  });
});
