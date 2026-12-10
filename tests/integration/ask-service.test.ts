import { configureConnection, initializeSchema } from '@/db/bootstrap';
import type { AskCategory } from '@/domain/ask/ask-parser';
import type { ManualEntryInput } from '@/domain/transaction/manual-entry';
import { createAskService } from '@/services/ask-service';
import { createInsightService } from '@/services/insight-service';
import { createTransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

// Tuesday 15 December 2026.
const NOW = new Date(2026, 11, 15, 12, 0, 0);
const clock = () => NOW;
const categories: AskCategory[] = [
  { id: 'cat_food', names: ['Food', 'খাবার'] },
  { id: 'cat_groceries', names: ['Groceries', 'বাজার'] },
  { id: 'cat_shopping', names: ['Shopping'] },
];

describe('ask service', () => {
  let db: TestDatabase;
  let ids: number;

  async function add(type: 'income' | 'expense', amountMinor: number, transactionDate: string, categoryId: string, merchant: string | null = null) {
    const entry: ManualEntryInput = {
      id: `id-${String(++ids).padStart(3, '0')}`,
      type,
      amountMinor,
      categoryId,
      transactionDate,
      merchant,
      description: null,
      notes: null,
    };
    await createTransactionService({ db: db.executor, newId: () => `log-${String(++ids)}`, clock }).addManual(entry);
    return entry.id;
  }

  const ask = (question: string) => createAskService(db.executor, clock).ask(question, categories, 0);

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    ids = 0;
    await add('expense', 12_050, '2026-11-03', 'cat_food', 'Star Kabab');
    await add('expense', 30_000, '2026-11-20', 'cat_groceries', 'Agora');
    await add('expense', 45_000, '2026-12-02', 'cat_groceries', 'Agora Ltd');
    await add('expense', 9_000_000_000, '2026-12-03', 'cat_shopping', 'Big');
    await add('expense', 20_000, '2026-12-10', 'cat_food', null);
    await add('income', 8_000_000, '2026-12-01', 'cat_salary');
    const deleted = await add('expense', 77_700, '2026-12-11', 'cat_food');
    await db.executor.run('UPDATE transactions SET deleted_at = ? WHERE id = ?', [NOW.toISOString(), deleted]);
    const reconcile = await add('expense', 50_000, '2026-12-12', 'cat_untracked');
    await db.executor.run("UPDATE transactions SET source = 'reconcile' WHERE id = ?", [reconcile]);
  });

  afterEach(() => db.close());

  it('answers category spending, and its working lists the same entries', async () => {
    const answer = await ask('How much did I spend on food last month?');
    expect(answer).toMatchObject({ status: 'answer', result: { kind: 'total', figure: { totalMinor: 12_050, count: 1 } } });
    if (answer.status !== 'answer' || answer.result.kind !== 'total') return;
    const working = await createInsightService(db.executor, () => 'x', clock).working(answer.result.figure.working);
    expect(working.totalMinor).toBe(answer.result.figure.totalMinor);
    expect(working.count).toBe(answer.result.figure.count);
  });

  it('leaves out deleted and Pocket Check entries, and handles large amounts exactly', async () => {
    const answer = await ask('খরচ এই মাসে কত');
    expect(answer).toMatchObject({ status: 'answer', result: { kind: 'total', figure: { totalMinor: 9_000_000_000 + 45_000 + 20_000, count: 3 } } });
  });

  it('answers income and merchant questions on merchant_key', async () => {
    expect(await ask('How much money did I receive this month?')).toMatchObject({ result: { figure: { totalMinor: 8_000_000, count: 1 } } });
    expect(await ask('How much did I spend at Agora this year')).toMatchObject({ result: { figure: { totalMinor: 75_000, count: 2 } } });
  });

  it('lists the largest expenses, largest first', async () => {
    const answer = await ask('top 2 expenses this year');
    expect(answer.status).toBe('answer');
    if (answer.status !== 'answer' || answer.result.kind !== 'largest') throw new Error('Expected a list');
    expect(answer.result.items.map((item) => item.amountMinor)).toEqual([9_000_000_000, 45_000]);
  });

  it('compares with the same days of last month', async () => {
    const answer = await ask('compare this month with last month');
    expect(answer).toMatchObject({
      result: { kind: 'compare', current: { totalMinor: 9_000_065_000 }, previous: { totalMinor: 12_050, working: { from: '2026-11-01', to: '2026-11-15' } } },
    });
  });

  it('names the category that went up the most', async () => {
    expect(await ask('Which category increased the most?')).toMatchObject({ result: { kind: 'increase', categoryId: 'cat_shopping', currentMinor: 9_000_000_000, previousMinor: 0 } });
  });

  it('asks which category, then answers the chosen one', async () => {
    const answer = await ask('food and groceries this month');
    expect(answer).toMatchObject({ status: 'needs_clarification', categoryIds: ['cat_food', 'cat_groceries'] });
    if (answer.status !== 'needs_clarification') return;
    const chosen = await createAskService(db.executor, clock).run({ intent: 'category_spending', range: answer.range, categoryId: 'cat_groceries' }, false);
    expect(chosen).toMatchObject({ result: { figure: { totalMinor: 45_000 } } });
  });

  it('refuses what it cannot read, and a specification that is not valid', async () => {
    expect(await ask("Robert'); DROP TABLE transactions;--")).toEqual({ status: 'unsupported' });
    expect(await createAskService(db.executor, clock).run({ intent: 'largest_expenses', range: { from: '2026-12-01', to: '2026-12-15' }, top: 500 }, false)).toEqual({ status: 'unsupported' });
    const count = await db.executor.getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM transactions');
    expect(count?.n).toBe(8);
  });
});
